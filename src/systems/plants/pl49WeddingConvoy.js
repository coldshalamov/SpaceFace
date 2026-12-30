// PL-49 The wedding convoy — three ships linked by ribbon lines in Helios, far off the beaten
// corridor. Slip clean under the ribbons and they flash gold for you. Boost through them and
// every horn in the convoy tells the sector. Lazy-spawn ONLY inside the activation radius —
// the 47-A replay never comes near.

import { laneEncounter, laneSite, actor } from '../plantLane.js';
import { cruise } from '../plantMotion.js';

export const PL49_UNDER_EVENT = 'plants:pl49:flewUnder';
export const PL49_BROKEN_EVENT = 'plants:pl49:ribbonBroken';

export const PL49_TUNING = Object.freeze({
  plId: 'pl49',
  ...laneSite('sector_helios_prime', 1580, -1360, 560),
  shipSpacingWu: 80,
  ribbonGapRangeWu: 90,
  convoySpeedWuS: 16,
  cleanSpeedWuS: 25,
  boostSpeedWuS: 60,
});

const T = PL49_TUNING;

function convoyShip(state, ref) {
  const ship = actor(state, ref);
  return ship?.pos && ship.alive !== false ? ship : null;
}

export const pl49WeddingConvoy = laneEncounter({
  name: 'plants49', site: T, needsVelocity: true,
  actors() {
    return {
      ships: Array.from({ length: 3 }, (_, i) => ({
        type: 'ship', team: 0, mass: 60, radius: 10,
        pos: { x: T.anchor.x, z: T.anchor.z - T.shipSpacingWu + i * T.shipSpacingWu },
        vel: { x: T.convoySpeedWuS, z: 0 },
        data: {
          pl49WeddingShip: true, convoyIndex: i, nonHostile: true,
          scanLabel: 'WEDDING CONVOY', ribbonIntact: true,
        },
      })),
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const left = convoyShip(state, scene.ships[0]);
    const middle = convoyShip(state, scene.ships[1]);
    const right = convoyShip(state, scene.ships[2]);
    if (!left || !middle || !right) return;
    for (const ship of [left, middle, right]) cruise(ship, T.convoySpeedWuS, 0);

    // The ribbon line runs down the convoy's flank — the gap is the midpoint of the line.
    const midZ = (left.pos.z + right.pos.z) / 2;
    const lineX = (left.pos.x + middle.pos.x + right.pos.x) / 3;
    const distToGap = Math.hypot(player.pos.x - lineX, player.pos.z - midZ);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);

    if (distToGap <= T.ribbonGapRangeWu) {
      if (playerSpeed >= T.boostSpeedWuS) {
        scene.resolved = true;
        for (const ship of [left, middle, right]) if (ship.data) ship.data.ribbonIntact = false;
        if (this.bus) {
          this.bus.emit(PL49_BROKEN_EVENT, { t: now });
          this.bus.emit('audio:sfx', { id: 'horn_chorus' });
          this.bus.emit('toast', { text: 'You snapped the wedding ribbon. Every horn in the convoy blares.', kind: 'warn', ttl: 3.8 });
        }
      } else if (playerSpeed <= T.cleanSpeedWuS) {
        scene.resolved = true;
        if (this.bus) {
          this.bus.emit(PL49_UNDER_EVENT, { t: now });
          this.bus.emit('presentation:vfxCue', { id: 'plants.pl49.ribbonGold', lane: 'plants',
            pos: { x: lineX, z: midZ }, color: '#ffcc44', particles: 10, lights: 2, magnitude: 3 });
          this.bus.emit('toast', { text: 'Wedding convoy flashes gold — clean pass under the ribbons.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },
});
