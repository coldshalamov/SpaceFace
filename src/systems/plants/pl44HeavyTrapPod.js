// PL-44 The heavy trap — a distress pod in Sker that is way too heavy on the Line for an escape
// pod, and two raiders waiting behind a rock. The tell is physical. So is the answer.

import { laneEncounter, laneSite, actor, movingActor, playerAttached, playerThrew } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { cruise } from '../plantMotion.js';

export const PL44_REVERSED_EVENT = 'plants:pl44:trapReversed';
export const PL44_SPRUNG_EVENT = 'plants:pl44:ambushSprung';

export const PL44_TUNING = Object.freeze({
  plId: 'pl44',
  ...laneSite('sector_sker_haven', 980, 820, 620),
  podMass: 320,
  lurkDistanceWu: 220,
  throwHitRangeWu: 95,
  springRangeWu: 80,
  rewardCr: 950,
});

const T = PL44_TUNING;
export const pl44HeavyTrapPod = laneEncounter({
  name: 'plants44', site: T,
  actors() {
    return {
      pod: {
        type: 'debris', mass: T.podMass, radius: 10, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: {
          pl44TrapPod: true, tetherable: true, scanLabel: 'ESCAPE POD — DISTRESS',
          latchNote: 'Way too heavy for an escape pod.',
        },
      },
      raiders: [-40, 40].map(dz => ({
        type: 'ship', team: 2, mass: 48, radius: 9,
        pos: { x: T.anchor.x - T.lurkDistanceWu, z: T.anchor.z + dz },
        vel: { x: 0, z: 0 },
        data: { pl44Ambush: true, scanLabel: 'LURKING RAIDER', hull: 80, hullMax: 80 },
      })),
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const pod = movingActor(state, scene.pod);
    if (!pod) return;

    // The reversal: their own decoy, express-delivered.
    if (playerThrew(state, pod, now)) {
      for (const ref of scene.raiders) {
        const raider = actor(state, ref);
        if (!raider?.pos || raider.alive === false) continue;
        if (Math.hypot(pod.pos.x - raider.pos.x, pod.pos.z - raider.pos.z) <= T.throwHitRangeWu) {
          scene.resolved = keep(this);
          raider.hull = 0;
          raider.alive = false;
          if (this.bus) {
            this.bus.emit('entity:retired', { id: raider.id, cause: 'plants:pl44:crushed', t: now });
            this.bus.emit(PL44_REVERSED_EVENT, { raiderId: raider.id, podId: pod.id, t: now });
            this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl44_trap_reversed', label: 'TRAP REVERSED' });
            this.bus.emit('toast', { text: 'Turned their own decoy into a wrecking ball.', kind: 'good', ttl: 3.6 });
          }
          return;
        }
      }
    }

    // Walked right up to it: sprung. On the Rope it trails close behind, and that is no walk-up.
    if (!playerAttached(state, pod) && !playerThrew(state, pod, now) && Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= T.springRangeWu) {
      scene.resolved = true;
      for (const ref of scene.raiders) {
        const raider = actor(state, ref);
        if (!raider || raider.alive === false) continue;
        if (raider.data) raider.data.ambushActive = true;
        if (raider.pos) {
          const dx = player.pos.x - raider.pos.x;
          const dz = player.pos.z - raider.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          cruise(raider, (dx / d) * 60, (dz / d) * 60);
        }
      }
      if (this.bus) this.bus.emit(PL44_SPRUNG_EVENT, { t: now });
    }
  },
});
