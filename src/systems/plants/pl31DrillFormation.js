// PL-31 The drill formation — three ships wheeling under the Dione gate ring with a fourth slot
// open. Hold the gap, matched speed, ten continuous seconds, and the formation counts you in.

import { laneEncounter, laneSite, actor, inPilotsHands } from '../plantLane.js';
import { TURN_S, coast, steerTo } from '../plantMotion.js';

export const PL31_ACCEPTED_EVENT = 'plants:pl31:accepted';

export const PL31_TUNING = Object.freeze({
  plId: 'pl31',
  ...laneSite('sector_dione_lane', 480, 520, 620),
  wheelRadiusWu: 130,
  wheelSpeedWuS: 55,
  gapRangeWu: 95,
  speedMatchWuS: 25,
  holdRequiredS: 10,
});

const T = PL31_TUNING;
const slotPos = (i, now) => {
  const angle = now * T.wheelSpeedWuS / T.wheelRadiusWu + i * Math.PI / 2;
  return { x: T.anchor.x + Math.cos(angle) * T.wheelRadiusWu, z: T.anchor.z + Math.sin(angle) * T.wheelRadiusWu };
};

export const pl31DrillFormation = laneEncounter({
  name: 'plants31', site: T,
  receipt: false,
  needsVelocity: true,
  actors(now) {
    return {
      ships: Array.from({ length: 3 }, (_, i) => ({
        type: 'ship', team: 0, mass: 40, radius: 8,
        pos: slotPos(i, now), vel: { x: 0, z: 0 },
        data: { pl31DrillShip: true, slotIndex: i, nonHostile: true, scanLabel: 'DRILL FORMATION' },
      })),
    };
  },
  enter(scene) {
    scene.holdS = 0;
  },
  step(scene, state, player, dt, now) {
    // The wheel: three ships on a deterministic circle, slots 0..2; slot 3 is the open gap.
    for (let i = 0; i < scene.ships.length; i++) {
      const ship = actor(state, scene.ships[i]);
      if (!ship || ship.alive === false || !ship.pos) continue;
      if (inPilotsHands(state, ship, now)) { coast(ship); continue; }
      const p = slotPos(i, now + TURN_S);
      steerTo(ship, p.x, p.z, T.wheelSpeedWuS * 2);
    }

    if (scene.accepted) return;

    // The open slot is index 3 on the same wheel.
    const gap = slotPos(3, now);
    const distGap = Math.hypot(player.pos.x - gap.x, player.pos.z - gap.z);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const speedDiff = Math.abs(playerSpeed - T.wheelSpeedWuS);

    if (distGap <= T.gapRangeWu && speedDiff <= T.speedMatchWuS) {
      scene.holdS += dt;
    } else {
      scene.holdS = 0;
    }

    if (scene.holdS >= T.holdRequiredS) {
      scene.accepted = true;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl31FormationAccepted = true;
      if (this.bus) {
        this.bus.emit(PL31_ACCEPTED_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Again. With him.', kind: 'good', ttl: 3.4 });
      }
    }
  },
});
