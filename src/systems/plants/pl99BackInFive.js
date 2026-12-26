// PL-99 Back in 5 — a berth window at Helios, off every lane, with a sign in it.
// All game it reads Back in 5. After any ending, it reads Gone fishing.

import { laneEncounter, actor } from '../plantLane.js';
export const PL99_SEEN_EVENT = 'plants:pl99:seenBackIn5';
export const PL99_FISHING_EVENT = 'plants:pl99:goneFishing';

export const PL99_TUNING = Object.freeze({
  plId: 'pl99',
  anchor: { x: -1620, z: -980 },
  sector: 'sector_helios_prime',
  activationRadiusWu: 520,
  signRangeWu: 200,
});

function hasAnyEnding(state) {
  if (state.story && state.story.endingId) return true;
  if (state.world && state.world.endingCompleted) return true;
  if (state.postEndingReplay && state.postEndingReplay.completed) return true;
  return false;
}

const T = PL99_TUNING;

export const pl99BackInFive = laneEncounter({
  name: 'plants99', site: T,
  receipt: false,
  actors() {
    return {
      sign: {
        type: 'prop', mass: 30, radius: 8, collides: false,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl99Sign: true, nonHostile: true, scanLabel: 'Back in 5' },
      },
    };
  },
  step(scene, state, player, dt, now) {
    const sign = actor(state, scene.sign);
    if (!sign || !sign.data) return;
    if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.signRangeWu) return;

    if (hasAnyEnding(state)) {
      if (!scene.fished) {
        scene.fished = true;
        sign.data.scanLabel = 'Gone fishing';
        if (this.bus) {
          this.bus.emit(PL99_FISHING_EVENT, { t: now });
          this.bus.emit('toast', { text: 'The berth sign no longer says Back in 5. It reads: Gone fishing.', kind: 'info', ttl: 5 });
        }
      }
    } else if (!scene.seen) {
      scene.seen = true;
      if (this.bus) this.bus.emit(PL99_SEEN_EVENT, { t: now });
    }
  },
});
