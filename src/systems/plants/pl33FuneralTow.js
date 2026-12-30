// PL-33 The funeral tow — a slow tow crosses Rib Street in Pallas and every lamp in the harbor
// dims. Dim yours and be nodded to. Boost past it and Rib Street remembers.

import { laneEncounter, laneSite, actor } from '../plantLane.js';
import { cruise } from '../plantMotion.js';

export const PL33_RESPECTED_EVENT = 'plants:pl33:respected';
export const PL33_DISRESPECTED_EVENT = 'plants:pl33:disrespected';

export const PL33_TUNING = Object.freeze({
  plId: 'pl33',
  ...laneSite('sector_pallas_drift', 420, -660, 640),
  crossingLengthWu: 700,
  crossingSpeedWuS: 24,
  respectRadiusWu: 320,
  disrespectRadiusWu: 260,
  dimSpeedWuS: 15,
  disrespectSpeedWuS: 65,
  respectHoldS: 3,
});

const T = PL33_TUNING;

export const pl33FuneralTow = laneEncounter({
  name: 'plants33', site: T,
  receipt: false,
  needsVelocity: true,
  actors() {
    return {
      tow: {
        type: 'ship', team: 0, mass: 130, radius: 14,
        pos: { x: T.anchor.x - T.crossingLengthWu / 2, z: T.anchor.z },
        vel: { x: T.crossingSpeedWuS, z: 0 },
        data: {
          pl33FuneralTow: true, nonHostile: true, scanLabel: 'FUNERAL TOW', lampsDimmed: true,
        },
      },
    };
  },
  enter(scene) {
    scene.dimHoldS = 0;
  },
  step(scene, state, player, dt, now) {
    const tow = actor(state, scene.tow);
    if (!tow || tow.alive === false || !tow.pos) return;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});

    cruise(tow, T.crossingSpeedWuS, 0);
    if (!scene.crossingDone) {
      if (tow.pos.x >= T.anchor.x + T.crossingLengthWu / 2) {
        scene.crossingDone = true;
      }

      const dist = Math.hypot(player.pos.x - tow.pos.x, player.pos.z - tow.pos.z);
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const quiet = (state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true)
        || (player.data && (player.data.cloaked === true || player.data.lampsOff === true))
        || player.quietMode === true || player.cloaked === true
        || (state.player && (state.player.quietMode === true || state.player.cloaked === true));

      // Disrespect: boosting past it close.
      if (world.pl33Disrespected !== true && world.pl33Respected !== true
        && dist <= T.disrespectRadiusWu && playerSpeed >= T.disrespectSpeedWuS) {
        world.pl33Disrespected = true;
        if (this.bus) {
          this.bus.emit(PL33_DISRESPECTED_EVENT, { t: now });
          this.bus.emit('toast', { text: "Rib Street remembers who didn't dim.", kind: 'warn', ttl: 3.6 });
        }
        return;
      }

      // Respect: lamps low while it passes.
      if (world.pl33Respected !== true && world.pl33Disrespected !== true
        && dist <= T.respectRadiusWu && (playerSpeed <= T.dimSpeedWuS || quiet)) {
        scene.dimHoldS += dt;
        if (scene.dimHoldS >= T.respectHoldS) {
          world.pl33Respected = true;
          if (this.bus) {
            this.bus.emit(PL33_RESPECTED_EVENT, { t: now });
            this.bus.emit('toast', { text: 'Rib Street nods as you dim your lamps.', kind: 'good', ttl: 3.6 });
          }
        }
      } else {
        scene.dimHoldS = 0;
      }
    }
  },
});
