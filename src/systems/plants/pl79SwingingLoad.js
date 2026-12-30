// PL-79 The swinging load — a heavy mass penduluming across the Hyperion Cut on a deterministic
// swing. Time the gap, or put a Line on it and take the swing out of it.

import { laneEncounter, laneSite, movingActor, playerAttached } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { TURN_S, steerTo } from '../plantMotion.js';

export const PL79_TIMED_EVENT = 'plants:pl79:timedPass';
export const PL79_CAUGHT_EVENT = 'plants:pl79:caught';

export const PL79_TUNING = Object.freeze({
  plId: 'pl79',
  ...laneSite('sector_hyperion_cut', -680, -620, 600),
  swingAmplitudeWu: 140,
  swingRate: 0.9,
  loadMass: 130,
  passBandWu: 60,
  catchHoldS: 3,
  rewardCr: 600,
});

const T = PL79_TUNING;
export const pl79SwingingLoad = laneEncounter({
  name: 'plants79', site: T,
  actors(now) {
    return {
      load: {
        type: 'debris', mass: T.loadMass, radius: 12, collides: true,
        pos: { x: T.anchor.x + Math.sin(now * T.swingRate) * T.swingAmplitudeWu, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl79Load: true, tetherable: true, nonHostile: true, scanLabel: 'SWINGING LOAD' },
      },
    };
  },

  enter(scene, now) {
    scene.catchHoldS = 0;
    scene.swingAmp = T.swingAmplitudeWu;
  },

  step(scene, state, player, dt, now) {
    const load = movingActor(state, scene.load);
    if (!load) return;

    // The pendulum: deterministic swing, damped while the player holds the Line on it.
    const latched = playerAttached(state, load);
    if (latched && !scene.caught) {
      scene.swingAmp = Math.max(0, scene.swingAmp - 60 * dt);
      scene.catchHoldS += dt;
      if (scene.catchHoldS >= T.catchHoldS && scene.swingAmp <= 20) {
        scene.caught = keep(this);
        load.data.steadied = true;
        if (this.bus) {
          this.bus.emit(PL79_CAUGHT_EVENT, { loadId: load.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl79_load_caught', label: 'CUT ANCHOR' });
          this.bus.emit('toast', { text: 'Load caught and steadied on the Cut anchor.', kind: 'good', ttl: 3.4 });
        }
      }
    } else if (!latched) {
      scene.catchHoldS = 0;
    }

    const swingAt = (t) => (scene.caught ? 0 : Math.sin(t * T.swingRate) * scene.swingAmp);
    const swingX = swingAt(now);
    steerTo(load, T.anchor.x + swingAt(now + TURN_S), T.anchor.z, 220);

    // The timed pass: crossing the Cut center while the load is far from center.
    if (!scene.timed && !scene.caught) {
      const playerCrossing = Math.abs(player.pos.z - T.anchor.z) <= T.passBandWu
        && Math.abs(player.pos.x - T.anchor.x) <= 40;
      const loadFar = Math.abs(swingX) >= 90;
      if (playerCrossing && loadFar) {
        scene.timed = true;
        if (this.bus) {
          this.bus.emit(PL79_TIMED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Clean timing under the Cut load.', kind: 'good', ttl: 3.0 });
        }
      }
    }
  },
});
