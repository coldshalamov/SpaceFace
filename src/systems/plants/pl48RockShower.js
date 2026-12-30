// PL-48 The rock shower — a directional sweep of gravel crossing the lane in Pallas, and one
// hauler big enough to hide behind. Ride its lee, or send the shower home.

import { laneEncounter, laneSite, actor, playerThrew, holdCourse } from '../plantLane.js';
import { coast } from '../plantMotion.js';

export const PL48_SHELTERED_EVENT = 'plants:pl48:sheltered';
export const PL48_SENT_BACK_EVENT = 'plants:pl48:sentBack';

export const PL48_TUNING = Object.freeze({
  haulerSpeedWuS: 12,
  plId: 'pl48',
  ...laneSite('sector_pallas_drift', 1060, 740, 640),
  rockCount: 5,
  showerDir: { x: -1, z: 0 },
  showerSpeedWuS: 70,
  rockSpreadWu: 60,
  leeRangeWu: 130,
  rockMaxAge: 16,
});

const T = PL48_TUNING;
export const pl48RockShower = laneEncounter({
  name: 'plants48', site: T,
  actors(now) {
    return {
      hauler: {
        type: 'ship', team: 0, mass: 160, radius: 16,
        pos: { ...T.anchor }, vel: { x: T.haulerSpeedWuS, z: 0 },
        data: { pl48Hauler: true, nonHostile: true, scanLabel: 'HEAVY HAULER' },
      },
      rocks: Array.from({ length: T.rockCount }, (_, i) => ({
        type: 'debris', mass: 60, radius: 9, collides: true,
        pos: {
          x: T.anchor.x + 400 + i * 40,
          z: T.anchor.z - T.rockSpreadWu + i * (T.rockSpreadWu / 2),
        },
        vel: { x: T.showerDir.x * T.showerSpeedWuS, z: T.showerDir.z * T.showerSpeedWuS },
        data: { pl48ShowerRock: true, tetherable: true, bornAt: now, scanLabel: 'SHOWER ROCK' },
      })),
    };
  },

  step(scene, state, player, dt, now) {
    const hauler = actor(state, scene.hauler);
    if (hauler && hauler.alive !== false) holdCourse(state, hauler, T.haulerSpeedWuS, 0, now);
    let showerPresent = false;
    // The shower sweeps through.
    for (const ref of scene.rocks) {
      const rock = actor(state, ref);
      if (!rock?.pos || !rock.data || rock.alive === false) continue;
      if (rock.vel) {
        coast(rock);
        if (now - (Number(rock.data?.bornAt) || 0) > T.rockMaxAge) {
          rock.alive = false;
          continue;
        }
      }
      if (hauler?.pos && Math.abs(rock.pos.x - hauler.pos.x) <= 260) showerPresent = true;

      // Sent back upstream: player-thrown rock moving against the shower.
      if (!scene.sentBack && rock.vel) {
        const upstream = (rock.vel.x * T.showerDir.x + rock.vel.z * T.showerDir.z) < -30;
        if (upstream && playerThrew(state, rock, now)) {
          scene.sentBack = true;
          if (this.bus) {
            this.bus.emit(PL48_SENT_BACK_EVENT, { rockId: rock.id, t: now });
            this.bus.emit('toast', { text: 'Sent the shower right back where it came from.', kind: 'good', ttl: 3.4 });
          }
        }
      }
    }

    if (!scene.sheltered && showerPresent && hauler.alive !== false) {
      const dx = player.pos.x - hauler.pos.x;
      const dz = player.pos.z - hauler.pos.z;
      const dist = Math.hypot(dx, dz);
      const inLee = dx > 0 && Math.abs(dz) <= 60 && dist <= T.leeRangeWu + 40;
      if (inLee) {
        scene.sheltered = true;
        if (this.bus) {
          this.bus.emit(PL48_SHELTERED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Hauler takes the gravel while you ride its lee.', kind: 'good', ttl: 3.4 });
        }
      }
    }
  },
});
