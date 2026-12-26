// PL-35 The Quiet — Phoebe keeps a quiet harbor, and during the Quiet a boost makes every lamp
// in the harbor turn on you. Sit still afterward and Keeper Aud lets it pass.

import { laneEncounter, actor } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL35_LAMPS_TURNED_EVENT = 'plants:pl35:lampsTurned';
export const PL35_SETTLED_EVENT = 'plants:pl35:settled';

export const PL35_TUNING = Object.freeze({
  plId: 'pl35',
  dockPos: Object.freeze(sectorLocalToGlobalForSector({ x: 0, z: 0 }, 'sector_phoebe_echo')),
  harborRadiusWu: 750,
  boostSpeedWuS: 65,
  quietCycleS: 120,
  quietWindowS: 60,
  settleHoldS: 5,
  settleMaxSpeedWuS: 8,
  harborShipCount: 4,
});

export function pl35QuietActive(state) {
  if (state.world && state.world.phoebeQuietActive === false) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  return (now % PL35_TUNING.quietCycleS) < PL35_TUNING.quietWindowS;
}

const PL35_SECTOR = 'sector_phoebe_echo';

const T = PL35_TUNING;

export const pl35PhoebeQuiet = laneEncounter({
  name: 'plants35', site: { sectorId: PL35_SECTOR, anchor: T.dockPos, activationRadiusWu: T.harborRadiusWu + 200 },
  receipt: false,
  needsVelocity: true,

  actors() {
    const ships = Array.from({ length: T.harborShipCount }, (_, i) => {
      const angle = (i / T.harborShipCount) * Math.PI * 2;
      return {
        type: 'ship', team: 0, mass: 70, radius: 10,
        pos: { x: T.dockPos.x + Math.cos(angle) * 320, z: T.dockPos.z + Math.sin(angle) * 320 },
        vel: { x: 0, z: 0 },
        data: { pl35HarborShip: true, nonHostile: true, scanLabel: 'HARBOR SHIP', lampBearing: null },
      };
    });
    return { ships };
  },
  step(scene, state, player, dt, now) {
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const inHarbor = Math.hypot(player.pos.x - T.dockPos.x, player.pos.z - T.dockPos.z) <= T.harborRadiusWu;
    const boosting = playerSpeed >= T.boostSpeedWuS || (state.input && state.input.boost === true);

    // The glare: boosting during the Quiet inside the harbor.
    if (!scene.glaring && inHarbor && boosting && pl35QuietActive(state)) {
      scene.glaring = true;
      scene.stillS = 0;
      for (const ref of scene.ships) {
        const ship = actor(state, ref);
        if (!ship || ship.alive === false || !ship.pos || !ship.data) continue;
        ship.data.lampBearing = Math.atan2(player.pos.z - ship.pos.z, player.pos.x - ship.pos.x);
        ship.data.lampsOnPlayer = true;
      }
      if (this.bus) {
        this.bus.emit(PL35_LAMPS_TURNED_EVENT, { t: now });
        this.bus.emit('audio:sfx', { id: 'quiet_glare' });
        this.bus.emit('toast', { text: 'Every lamp in Phoebe harbor turns on you.', kind: 'warn', ttl: 3.6 });
      }
    }

    // Easing it: sit still under the lamps.
    if (scene.glaring) {
      // Lamps track the player while the glare holds.
      for (const ref of scene.ships) {
        const ship = actor(state, ref);
        if (!ship || ship.alive === false || !ship.pos || !ship.data || !ship.data.lampsOnPlayer) continue;
        ship.data.lampBearing = Math.atan2(player.pos.z - ship.pos.z, player.pos.x - ship.pos.x);
      }
      if (playerSpeed <= T.settleMaxSpeedWuS) {
        scene.stillS += dt;
      } else {
        scene.stillS = 0;
      }
      if (scene.stillS >= T.settleHoldS) {
        scene.glaring = false;
        for (const ref of scene.ships) {
          const ship = actor(state, ref);
          if (ship && ship.data) ship.data.lampsOnPlayer = false;
        }
        if (this.bus) {
          this.bus.emit(PL35_SETTLED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Keeper Aud watches you cut thrust, and lets it pass.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },
});
