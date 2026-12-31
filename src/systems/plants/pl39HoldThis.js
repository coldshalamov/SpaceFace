// PL-39 "Hold this." — a patrol chasing a smuggler through Ceres, and as you come up on them the
// smuggler flings a pod right across your bow. Keep it, hand it over, or return to sender.

import { laneEncounter, laneSite, actor, movingActor, playerThrew, spawnActor, holdCourse } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { coast, cruise } from '../plantMotion.js';

export const PL39_TOSSED_EVENT = 'plants:pl39:tossed';
export const PL39_KEPT_EVENT = 'plants:pl39:kept';
export const PL39_HANDED_EVENT = 'plants:pl39:handedOver';
export const PL39_THROWN_BACK_EVENT = 'plants:pl39:thrownBack';

export const PL39_TUNING = Object.freeze({
  plId: 'pl39',
  ...laneSite('sector_ceres_belt', -2900, 2300, 640),
  tossRangeWu: 360,
  smugglerSpeedWuS: 34,
  patrolSpeedWuS: 36,
  keepDistanceWu: 420,
  handoverRangeWu: 120,
  throwbackRangeWu: 90,
  keepRewardCr: 700,
  handoverRewardCr: 600,
});

const T = PL39_TUNING;
export const pl39HoldThis = laneEncounter({
  name: 'plants39', site: T,
  actors() {
    return {
      smuggler: {
        type: 'ship', team: 2, mass: 55, radius: 9,
        pos: { ...T.anchor }, vel: { x: T.smugglerSpeedWuS, z: 0 },
        data: { pl39Smuggler: true, scanLabel: 'RUNNING SMUGGLER' },
      },
      patrol: {
        type: 'ship', team: 0, mass: 90, radius: 12,
        pos: { x: T.anchor.x - 160, z: T.anchor.z }, vel: { x: T.patrolSpeedWuS, z: 0 },
        data: { pl39Patrol: true, nonHostile: true, scanLabel: 'PATROL' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    const smuggler = movingActor(state, scene.smuggler);
    const patrol = actor(state, scene.patrol);
    if (!smuggler) return;
    // The chase runs downlane.
    if (!smuggler.data.tumbled) holdCourse(state, smuggler, T.smugglerSpeedWuS, 0, now);
    if (patrol && patrol.alive !== false) holdCourse(state, patrol, T.patrolSpeedWuS, 0, now);

    // The toss: close enough, and the pod comes across your bow.
    if (!scene.tossed) {
      if (Math.hypot(player.pos.x - smuggler.pos.x, player.pos.z - smuggler.pos.z) <= T.tossRangeWu
        && typeof this.helpers?.spawnEntity === 'function') {
        scene.tossed = true;
        const dx = player.pos.x - smuggler.pos.x;
        const dz = player.pos.z - smuggler.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        scene.pod = spawnActor(this, {
          type: 'debris', mass: 14, radius: 5, collides: true,
          pos: { x: smuggler.pos.x, z: smuggler.pos.z },
          vel: { x: (dx / d) * 70, z: (dz / d) * 70 },
          data: { pl39Pod: true, tetherable: true, scanLabel: 'UNMARKED POD', thrownAt: now },
        });
        if (this.bus) {
          this.bus.emit(PL39_TOSSED_EVENT, { podId: scene.pod?.id ?? null, t: now });
          this.bus.emit('toast', { text: 'Hold this.', kind: 'info', ttl: 2.6 });
        }
      }
      return;
    }

    if (scene.resolved) return;
    const pod = movingActor(state, scene.pod);
    if (!pod) return;
    coast(pod);

    // Returned to sender: a player-thrown pod back at the smuggler.
    const thrown = playerThrew(state, pod, now);
    if (thrown && Math.hypot(pod.pos.x - smuggler.pos.x, pod.pos.z - smuggler.pos.z) <= T.throwbackRangeWu) {
      scene.resolved = true;
      smuggler.data.tumbled = true;
      cruise(smuggler, smuggler.vel.x * 0.3, 40);
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:returned', t: now });
        this.bus.emit(PL39_THROWN_BACK_EVENT, { podId: pod.id, t: now });
        this.bus.emit('toast', { text: 'Returned to sender.', kind: 'good', ttl: 3.0 });
      }
      return;
    }

    // Handed over: brought to the patrol.
    if (patrol && patrol.alive !== false && patrol.pos
      && Math.hypot(pod.pos.x - patrol.pos.x, pod.pos.z - patrol.pos.z) <= T.handoverRangeWu) {
      scene.resolved = keep(this);
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:handedOver', t: now });
        this.bus.emit(PL39_HANDED_EVENT, { podId: pod.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.handoverRewardCr, reason: 'pl39_handed_over', label: 'PATROL RECEIPT' });
        this.bus.emit('toast', { text: 'Patrol logs the pod — clean slate.', kind: 'good', ttl: 3.2 });
      }
      return;
    }

    // Kept: hauled far from the patrol while player-attributed.
    if (patrol && patrol.pos) {
      const distPatrol = Math.hypot(pod.pos.x - patrol.pos.x, pod.pos.z - patrol.pos.z);
      const playerNearPod = Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= 130;
      if (distPatrol >= T.keepDistanceWu && playerNearPod) {
        scene.resolved = keep(this);
        pod.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:kept', t: now });
          this.bus.emit(PL39_KEPT_EVENT, { podId: pod.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.keepRewardCr, reason: 'pl39_kept_pod', label: 'UNMARKED POD' });
        }
      }
    }
  },
});
