// PL-43 Juno's heavy load — Juno Castellane with more haul than ship. Put your Line on the other
// side and she splits it with you — and the scorch marks remember (feeds PL-20 directly).
// Walk away and she manages it herself, and the whole dock hears how.

import { laneEncounter, laneSite, movingActor, playerAttached, holdCourse } from '../plantLane.js';
import { keep } from '../plantSupport.js';
import { coast } from '../plantMotion.js';

export const PL43_SPLIT_EVENT = 'plants:pl43:helpedAndSplit';
export const PL43_SOLO_EVENT = 'plants:pl43:managedAlone';

export const PL43_TUNING = Object.freeze({
  plId: 'pl43',
  ...laneSite('sector_ceres_belt', -3000, -1900, 640),
  sightRangeWu: 500,
  abandonRangeWu: 750,
  junoSpeedWuS: 8,
  haulDistanceWu: 220,
  rewardCr: 1000,
});

const T = PL43_TUNING;
export const pl43JunoHeavyLoad = laneEncounter({
  name: 'plants43', site: T,
  actors() {
    return {
      juno: {
        type: 'ship', team: 0, mass: 95, radius: 12,
        pos: { ...T.anchor }, vel: { x: T.junoSpeedWuS, z: 0 },
        data: { pl43Juno: true, nonHostile: true, scanLabel: 'JUNO CASTELLANE', pilotName: 'Juno Castellane' },
      },
      load: {
        type: 'debris', mass: 260, radius: 16, collides: true,
        pos: { x: T.anchor.x - 40, z: T.anchor.z + 12 }, vel: { x: 7, z: 0 },
        data: { pl43Load: true, tetherable: true, nonHostile: true, scanLabel: 'OVERLOADED HAUL' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const load = movingActor(state, scene.load);
    if (!load) return;
    const juno = movingActor(state, scene.juno);
    coast(load);
    if (juno) holdCourse(state, juno, T.junoSpeedWuS, 0, now);

    const distPlayer = Math.hypot(player.pos.x - load.pos.x, player.pos.z - load.pos.z);
    if (!scene.sighted && distPlayer <= T.sightRangeWu) scene.sighted = true;

    // Latched alongside: the haul speeds up and the split counts the distance.
    const latched = playerAttached(state, load);
    if (latched && !scene.latchPos) {
      scene.latchPos = { x: load.pos.x, z: load.pos.z };
    }
    if (scene.latchPos && (latched || distPlayer <= 150)) {
      const hauled = Math.hypot(load.pos.x - scene.latchPos.x, load.pos.z - scene.latchPos.z);
      if (hauled >= T.haulDistanceWu) {
        scene.resolved = keep(this);
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.junoJobTogether = true; // PL-20: the scorch marks update.
        if (this.bus) {
          this.bus.emit(PL43_SPLIT_EVENT, { loadId: load.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl43_juno_split', label: 'JUNO SPLIT' });
          this.bus.emit('toast', { text: 'Juno splits the haul with you.', kind: 'good', ttl: 3.4 });
        }
        return;
      }
    }

    // Walked away after seeing her: she manages, and the dock hears.
    if (scene.sighted && distPlayer > T.abandonRangeWu) {
      scene.resolved = true;
      if (this.bus) {
        this.bus.emit(PL43_SOLO_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Juno managed it herself — and told the whole dock.', kind: 'info', ttl: 3.6 });
      }
    }
  },
});
