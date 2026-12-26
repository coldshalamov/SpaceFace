// PL-77 The scar kite — a kite on a long tether flown from Ashfall's scar. Slip under it gentle
// and it is nothing but lovely. Hit it fast and a window goes dark.

import { laneEncounter, laneSite, actor } from '../plantLane.js';

export const PL77_UNDER_EVENT = 'plants:pl77:flewUnder';
export const PL77_SNAGGED_EVENT = 'plants:pl77:snagged';

export const PL77_TUNING = Object.freeze({
  plId: 'pl77',
  ...laneSite('sector_ashfall_reach', -660, 720, 560),
  kiteOffset: { x: 0, z: -160 },
  midpointRangeWu: 90,
  gentleSpeedWuS: 35,
  boostSpeedWuS: 60,
  darkWindowS: 180,
});

const T = PL77_TUNING;
export const pl77ScarKite = laneEncounter({
  name: 'plants77', site: T, needsVelocity: true,
  actors() {
    return {
      kite: {
        type: 'prop', mass: 4, radius: 6, collides: true,
        pos: { x: T.anchor.x + T.kiteOffset.x, z: T.anchor.z + T.kiteOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl77Kite: true, nonHostile: true, scanLabel: 'SCAR KITE', tetherIntact: true },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const kite = actor(state, scene.kite);
    if (!kite?.data || kite.alive === false || !kite.pos) return;

    const distMid = Math.hypot(player.pos.x - (T.anchor.x + kite.pos.x) / 2,
      player.pos.z - (T.anchor.z + kite.pos.z) / 2);
    const distKite = Math.hypot(player.pos.x - kite.pos.x, player.pos.z - kite.pos.z);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);

    if (distMid <= T.midpointRangeWu || distKite <= 50) {
      if (playerSpeed >= T.boostSpeedWuS || distKite <= 26) {
        scene.resolved = true;
        kite.data.tetherIntact = false;
        state.world.pl77DarkWindowUntil = now + T.darkWindowS;
        if (this.bus) {
          this.bus.emit(PL77_SNAGGED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Kite snagged — a scar window goes dark for a while.', kind: 'warn', ttl: 3.6 });
        }
      } else if (playerSpeed <= T.gentleSpeedWuS && distMid <= T.midpointRangeWu) {
        scene.resolved = true;
        if (this.bus) {
          this.bus.emit(PL77_UNDER_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Clean under the scar kite.', kind: 'good', ttl: 3.0 });
        }
      }
    }
  },
});
