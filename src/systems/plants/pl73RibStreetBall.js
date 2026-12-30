// PL-73 The Rib Street ball — a child's ball bouncing down the street off the plates in Pallas.
// Send it back through the window it came from.

import { laneEncounter, laneSite, movingActor, playerAttached, playerThrew, markPlayerImpact } from '../plantLane.js';
import { cruise } from '../plantMotion.js';

export const PL73_RETURNED_EVENT = 'plants:pl73:returned';

export const PL73_TUNING = Object.freeze({
  plId: 'pl73',
  ...laneSite('sector_pallas_drift', -740, -680, 560),
  windowRangeWu: 70,
  bounceSpeedWuS: 26,
});

const T = PL73_TUNING;
export const pl73RibStreetBall = laneEncounter({
  name: 'plants73', site: T,
  bind: markPlayerImpact('ball'),
  actors() {
    return {
      ball: {
        type: 'debris', mass: 2, radius: 3, collides: true,
        pos: { x: T.anchor.x + 60, z: T.anchor.z + 40 },
        vel: { x: T.bounceSpeedWuS, z: -T.bounceSpeedWuS * 0.6 },
        data: { pl73Ball: true, tetherable: true, nonHostile: true, scanLabel: "CHILD'S BALL" },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.returned) return;

    const ball = movingActor(state, scene.ball);
    if (!ball) return;
    const playerTouched = ball.data.playerTouched === true || playerThrew(state, ball, now);
    // Bouncing down the street: off a plate every half second, until a pilot has it.
    const beat = Math.floor(now * 2);
    const bounces = beat !== scene.beat && !playerTouched && !playerAttached(state, ball);
    scene.beat = beat;
    cruise(ball, ball.vel.x, bounces ? -ball.vel.z : ball.vel.z);

    // Back through the window with a player touch on it.
    if (playerTouched
      && Math.hypot(ball.pos.x - T.anchor.x, ball.pos.z - T.anchor.z) <= T.windowRangeWu) {
      scene.returned = true;
      ball.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: ball.id, cause: 'plants:pl73:returned', t: now });
        this.bus.emit(PL73_RETURNED_EVENT, { ballId: ball.id, t: now });
        this.bus.emit('presentation:vfxCue', { id: 'plants.pl73.windowCheer', lane: 'plants',
          pos: { x: T.anchor.x, z: T.anchor.z }, color: '#ffd9a0', particles: 4, lights: 1, magnitude: 1 });
        this.bus.emit('toast', { text: 'The ball bounces straight back through the Rib Street window.', kind: 'good', ttl: 3.4 });
      }
    }
  },
});
