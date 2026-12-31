// PL-24 The leaking container — a loose-doored container drifts down the Tethys track spilling
// small boxes. Follow the trail and pick them up for pocket money, or bump the door shut and the
// hauler flashes thanks.

import { laneEncounter, actor, spawnActor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep } from '../plantSupport.js';
import { coast } from '../plantMotion.js';

export const PL24_BOX_CLAIMED_EVENT = 'plants:pl24:boxClaimed';
export const PL24_DOOR_SHUT_EVENT = 'plants:pl24:doorShut';

export const PL24_TUNING = Object.freeze({
  plId: 'pl24',
  spawnPos: Object.freeze(sectorLocalToGlobalForSector({ x: -1000, z: 2450 }, 'sector_tethys_junction')),
  activationRadiusWu: 620,
  driftVel: { x: 22, z: 6 },
  leakIntervalS: 5,
  maxBoxes: 5,
  boxCollectRangeWu: 60,
  boxRewardCr: 140,
  doorShutRewardCr: 450,
  shutMinClosingWuS: 14,
});

const PL24_SECTOR = 'sector_tethys_junction';

const T = PL24_TUNING;

export const pl24LeakingContainer = laneEncounter({
  name: 'plants24', site: { sectorId: PL24_SECTOR, anchor: T.spawnPos, activationRadiusWu: T.activationRadiusWu },
  actors() {
    return {
      container: {
        type: 'debris', mass: 160, radius: 16, collides: true,
        pos: { ...T.spawnPos }, vel: { ...T.driftVel },
        data: { pl24Container: true, nonHostile: true, scanLabel: 'LOOSE-DOOR CONTAINER', tetherable: true },
      },
    };
  },
  enter(scene, now) {
    scene.boxes = [];
    scene.nextLeakAt = now + T.leakIntervalS;
  },
  bind(on, s) {
    on('physics:impact', (scene, p) => {
      if (scene.doorShut) return;
      const aId = p.aId != null ? p.aId : p.entityId;
      const bId = p.bId != null ? p.bId : p.otherId;
      if (aId == null || bId == null) return;
      if (!scene.container) return;
      if (aId !== scene.container.id && bId !== scene.container.id) return;
      const otherId = aId === scene.container.id ? bId : aId;
      if (String(otherId) !== String(s.playerId)) return;
      const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
      if (closing < T.shutMinClosingWuS) return;
      const container = actor(s, scene.container);
      if (!container) return;
      scene.doorShut = keep(this);
      const now = Number.isFinite(s.simTime) ? s.simTime : 0;
      if (container.data) container.data.doorShut = true;
      if (this.bus) {
        this.bus.emit(PL24_DOOR_SHUT_EVENT, { containerId: scene.container.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.doorShutRewardCr, reason: 'pl24_door_shut', label: 'HAULER THANKS' });
        this.bus.emit('toast', { text: 'Container door latched shut. Hauler flashes thanks.', kind: 'good', ttl: 3.4 });
      }
    });
  },
  step(scene, state, player, dt, now) {
    const container = actor(state, scene.container);
    if (!container || container.alive === false || !container.pos || !container.vel) return;
    coast(container);

    // Leaking, one box at a time, capped.
    if (!scene.doorShut && now >= scene.nextLeakAt) {
      scene.boxes = scene.boxes.filter(ref => {
        const b = actor(state, ref);
        return b && b.alive !== false;
      });
      if (scene.boxes.length < T.maxBoxes && typeof this.helpers?.spawnEntity === 'function') {
        const box = spawnActor(this, {
          type: 'debris', mass: 8, radius: 4, collides: true,
          pos: { x: container.pos.x - 18, z: container.pos.z + 6 },
          vel: { x: container.vel.x * 0.8, z: container.vel.z * 0.8 },
          data: { pl24Box: true, nonHostile: true, scanLabel: 'SPILLED BOX', tetherable: true },
        });
        if (box) scene.boxes.push(box);
        scene.nextLeakAt = now + T.leakIntervalS;
      } else {
        scene.nextLeakAt = now + T.leakIntervalS;
      }
    }

    // Collecting the trail.
    for (const ref of [...scene.boxes]) {
      const box = actor(state, ref);
      if (!box || box.alive === false || !box.pos) continue;
      if (Math.hypot(player.pos.x - box.pos.x, player.pos.z - box.pos.z) <= T.boxCollectRangeWu) {
        box.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: box.id, cause: 'plants:pl24:claimed', t: now });
          this.bus.emit(PL24_BOX_CLAIMED_EVENT, { boxId: box.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.boxRewardCr, reason: 'pl24_spilled_box', label: 'SPILLED CARGO' });
        }
      }
    }
  },
});
