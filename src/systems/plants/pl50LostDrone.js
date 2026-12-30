// PL-50 The lost drone — a small drone in Ceres that decides you are the way home and mirrors
// your every move. Lead it through the gate to Vesta, all the way to its owner's dock, and it
// zips into its bay like it was never lost.

import { laneEncounter, laneSite, movingActor, inPilotsHands } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { coast, cruise } from '../plantMotion.js';

export const PL50_FOLLOWING_EVENT = 'plants:pl50:following';
export const PL50_HOME_EVENT = 'plants:pl50:returnedHome';

export const PL50_TUNING = Object.freeze({
  plId: 'pl50',
  ...laneSite('sector_ceres_belt', 860, -1140, 620),
  followRangeWu: 260,
  handoffRangeWu: 400,
  ownerDockPos: Object.freeze(sectorLocalToGlobalForSector({ x: 300, z: -200 }, 'sector_vesta_forge')),
  homeRangeWu: 360,
  followOffsetWu: 55,
  rewardCr: 1400,
});

const T = PL50_TUNING;
export const pl50LostDrone = laneEncounter({
  name: 'plants50', site: T, needsVelocity: true, destination: 'sector_vesta_forge',
  actors() {
    return {
      drone: {
        type: 'ship', team: 0, mass: 8, radius: 4,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl50LostDrone: true, nonHostile: true, scanLabel: 'LOST DRONE' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.home) return;
    const sectorId = state.world.currentSectorId;

    const drone = movingActor(state, scene.drone);
    if (!drone) return;

    const dist = Math.hypot(player.pos.x - drone.pos.x, player.pos.z - drone.pos.z);

    if (!scene.following) {
      if (sectorId === 'sector_ceres_belt' && dist <= T.followRangeWu) {
        scene.following = true;
        drone.data.scanLabel = 'LOST DRONE — FOLLOWING';
        if (this.bus) {
          this.bus.emit(PL50_FOLLOWING_EVENT, { droneId: drone.id, t: now });
          this.bus.emit('toast', { text: 'The lost drone falls in behind you.', kind: 'info', ttl: 3.0 });
        }
      }
      return;
    }

    // It mirrors you: your velocity, your heading, one boat-length back.
    if (inPilotsHands(state, drone, now)) {
      coast(drone);
    } else if (dist > T.followOffsetWu) {
      const dx = player.pos.x - drone.pos.x;
      const dz = player.pos.z - drone.pos.z;
      const d = dist || 1;
      const speed = Math.max(Math.hypot(player.vel.x || 0, player.vel.z || 0), 60);
      cruise(drone, (dx / d) * speed, (dz / d) * speed);
    } else {
      cruise(drone, player.vel.x || 0, player.vel.z || 0);
    }

    // The gate handoff: it crosses with you while it is close aboard, like any hauled cargo.
    if (sectorId === 'sector_vesta_forge') {
      // Home is the owner dock in Vesta.
      if (Math.hypot(drone.pos.x - T.ownerDockPos.x, drone.pos.z - T.ownerDockPos.z) <= T.homeRangeWu
        && dist <= T.handoffRangeWu) {
        scene.home = keep(this);
        drone.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: drone.id, cause: 'plants:pl50:home', t: now });
          this.bus.emit(PL50_HOME_EVENT, { droneId: drone.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl50_drone_home', label: 'DRONE OWNER' });
          this.bus.emit('toast', { text: 'Lost drone zips into its Vesta bay — owner waves thanks.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },
});
