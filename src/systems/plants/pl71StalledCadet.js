// PL-71 The stalled cadet — one skiff out of the formation line in Dione, and Baig is counting.
// Get them back in the slot before four.

import { laneEncounter, laneSite, movingActor, drift, playerAttached, markPlayerImpact } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL71_COUNT_EVENT = 'plants:pl71:count';
export const PL71_SAVED_EVENT = 'plants:pl71:saved';
export const PL71_FAILED_EVENT = 'plants:pl71:failed';

export const PL71_TUNING = Object.freeze({
  plId: 'pl71',
  ...laneSite('sector_dione_lane', 760, -740, 600),
  slotOffset: { x: 0, z: 0 },
  stallOffset: { x: 90, z: 70 },
  slotRangeWu: 70,
  countCadenceS: 2.5,
  rewardCr: 350,
});

const T = PL71_TUNING;
const slot = { x: T.anchor.x + T.slotOffset.x, z: T.anchor.z + T.slotOffset.z };

export const pl71StalledCadet = laneEncounter({
  name: 'plants71', site: T,
  bind: markPlayerImpact('cadet', 'playerNudged'),
  actors() {
    return {
      cadet: {
        type: 'ship', team: 0, mass: 24, radius: 6,
        pos: { x: T.anchor.x + T.stallOffset.x, z: T.anchor.z + T.stallOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl71Cadet: true, nonHostile: true, scanLabel: 'STALLED CADET', tetherable: true },
      },
    };
  },

  enter(scene, now) {
    scene.count = 1;
    scene.nextCountAt = now + T.countCadenceS;
    this.bus?.emit(PL71_COUNT_EVENT, { count: 1, t: now });
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const cadet = movingActor(state, scene.cadet);
    if (!cadet) return;
    drift(cadet, dt);
    cadet.vel.x *= 0.98;
    cadet.vel.z *= 0.98;

    // Baig counts.
    if (now >= scene.nextCountAt && scene.count < 4) {
      scene.count++;
      scene.nextCountAt = now + T.countCadenceS;
      if (this.bus) this.bus.emit(PL71_COUNT_EVENT, { count: scene.count, t: now });
      if (scene.count >= 4) {
        scene.resolved = true;
        if (this.bus) {
          this.bus.emit(PL71_FAILED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Four. Lap again, cadet.', kind: 'info', ttl: 3.0 });
        }
        return;
      }
    }

    // Back in the slot in time.
    const inSlot = Math.hypot(cadet.pos.x - slot.x, cadet.pos.z - slot.z) <= T.slotRangeWu;
    if (inSlot && (cadet.data.playerNudged === true || playerAttached(state, cadet))) {
      scene.resolved = keep(this);
      if (this.bus) {
        this.bus.emit(PL71_SAVED_EVENT, { cadetId: cadet.id, count: scene.count, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl71_cadet_saved', label: 'BAIG' });
        this.bus.emit('toast', { text: 'Cadet back in line on three. Baig squints, lets it go.', kind: 'good', ttl: 3.6 });
      }
    }
  },
});
