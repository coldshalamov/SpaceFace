// PL-74 The paint pod — loose from the Io repaint crew, drifting off the Plate. Put it back on
// the Plate and the Plate wears a third colour until the next repaint.

import { laneEncounter, laneSite, movingActor, playerAttached, playerThrew, markPlayerImpact } from '../plantLane.js';
import { coast } from '../plantMotion.js';

export const PL74_STRIPED_EVENT = 'plants:pl74:striped';

export const PL74_TUNING = Object.freeze({
  plId: 'pl74',
  ...laneSite('sector_io_reach', 780, 740, 560),
  plateRangeWu: 85,
  driftVel: { x: -8, z: 11 },
});

const T = PL74_TUNING;
export const pl74PaintPod = laneEncounter({
  name: 'plants74', site: T,
  bind: markPlayerImpact('pod'),
  actors() {
    return {
      pod: {
        type: 'debris', mass: 12, radius: 5, collides: true,
        pos: { x: T.anchor.x + 130, z: T.anchor.z + 90 }, vel: { ...T.driftVel },
        data: { pl74PaintPod: true, tetherable: true, nonHostile: true, scanLabel: 'LOOSE PAINT POD' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.striped) return;

    const pod = movingActor(state, scene.pod);
    if (!pod) return;
    coast(pod);

    const playerTouched = pod.data.playerTouched === true || playerAttached(state, pod) || playerThrew(state, pod, now);
    if (playerTouched && Math.hypot(pod.pos.x - T.anchor.x, pod.pos.z - T.anchor.z) <= T.plateRangeWu) {
      scene.striped = true;
      pod.alive = false;
      state.world.pl74ThirdColourStripe = true;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl74:striped', t: now });
        this.bus.emit(PL74_STRIPED_EVENT, { podId: pod.id, t: now });
        this.bus.emit('toast', { text: 'A third-colour stripe splashes across the Plate until next repaint.', kind: 'good', ttl: 3.6 });
      }
    }
  },
});
