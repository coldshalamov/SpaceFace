// PL-23 Ansel's lunch queue — hulls line up polite at the shutter in Tethys. Wait your turn
// slow behind the queue and Ansel patches your hull on the house. Jump it at speed and every
// ship in line honks you out of the lane.

import { laneEncounter } from '../plantLane.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL23_SERVED_EVENT = 'plants:pl23:served';
export const PL23_HONKED_EVENT = 'plants:pl23:honkedOut';

export const PL23_TUNING = Object.freeze({
  plId: 'pl23',
  shutterPos: { x: 640, z: -520 },
  queueSpacingWu: 55,
  queueCount: 3,
  activationRadiusWu: 520,
  waitRangeWu: 200,
  waitMaxSpeedWuS: 14,
  waitRequiredS: 8,
  jumpMinSpeedWuS: 45,
  patchAmount: 25,
});

const PL23_SECTOR = 'sector_tethys_junction';
// The shutter is authored sector-local; live positions are galactic-global.
const SHUTTER = Object.freeze(sectorLocalToGlobalForSector(PL23_TUNING.shutterPos, PL23_SECTOR));

const T = PL23_TUNING;

export const pl23AnselsQueue = laneEncounter({
  name: 'plants23', site: { sectorId: PL23_SECTOR, anchor: SHUTTER, activationRadiusWu: T.activationRadiusWu },
  receipt: false,
  needsVelocity: true,
  actors() {
    return {
      queue: Array.from({ length: T.queueCount }, (_, i) => ({
        type: 'ship', team: 0, mass: 60, radius: 10,
        pos: { x: SHUTTER.x - 80 - i * T.queueSpacingWu, z: SHUTTER.z },
        vel: { x: 0, z: 0 },
        data: { pl23Queued: true, nonHostile: true, scanLabel: 'LUNCH QUEUE' },
      })),
    };
  },
  enter(scene) {
    scene.waitS = 0;
  },
  step(scene, state, player, dt, now) {
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const backOfQueueX = SHUTTER.x - 80 - (T.queueCount - 1) * T.queueSpacingWu;
    const distBack = Math.hypot(player.pos.x - (backOfQueueX - 50), player.pos.z - SHUTTER.z);

    // Cutting the line at speed: crossing ahead of the queued hulls fast.
    if (!scene.honked && !scene.served && playerSpeed >= T.jumpMinSpeedWuS
      && player.pos.x > backOfQueueX - 20 && player.pos.x < SHUTTER.x + 60
      && Math.abs(player.pos.z - SHUTTER.z) <= 90) {
      scene.honked = true;
      queuePhysicsImpulse(player, { x: -60, z: player.pos.z >= SHUTTER.z ? 40 : -40 }, { source: 'plants:pl23:honkedOut' });
      if (this.bus) {
        this.bus.emit(PL23_HONKED_EVENT, { t: now });
        this.bus.emit('audio:cue', {
          id: 'world.foghorn',
          position: { x: player.pos.x, z: player.pos.z },
          gain: 0.65,
        });
        this.bus.emit('toast', { text: 'Back of the line!', kind: 'warn', ttl: 2.8 });
      }
      return;
    }

    // Waiting your turn, slow, behind the queue.
    if (!scene.served && !scene.honked) {
      if (distBack <= T.waitRangeWu && playerSpeed <= T.waitMaxSpeedWuS) {
        scene.waitS += dt;
      } else {
        scene.waitS = Math.max(0, scene.waitS - dt * 2);
      }
      if (scene.waitS >= T.waitRequiredS) {
        scene.served = true;
        const hullMax = Number(player.hullMax) || Number(player.hull) + T.patchAmount;
        const before = Number(player.hull) || 0;
        player.hull = Math.min(hullMax, before + T.patchAmount);
        if (this.bus) {
          this.bus.emit(PL23_SERVED_EVENT, { t: now, patched: player.hull - before });
          this.bus.emit('toast', { text: "Ansel's shutter slides up: hot patch on the house.", kind: 'good', ttl: 3.6 });
        }
      }
    }
  },
});
