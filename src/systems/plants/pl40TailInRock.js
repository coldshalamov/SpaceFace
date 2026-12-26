// PL-40 The tail in the rock — a ship's tail wedged in a big Pallas rock, and it weighs twice
// what it should. Put the Line on it and pull.

import { laneEncounter, laneSite, actor, drift, playerAttached } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL40_FREED_EVENT = 'plants:pl40:pulledFree';

export const PL40_TUNING = Object.freeze({
  plId: 'pl40',
  ...laneSite('sector_pallas_drift', -1040, 860, 620),
  freeSeparationWu: 85,
  rewardCr: 1100,
});

const T = PL40_TUNING;
const receipt = 'plantsPl40Freed';

export const pl40TailInRock = laneEncounter({
  name: 'plants40', site: T, receipt,
  bind(on, state) {
    const yank = (scene, p) => {
      if (scene.freed || !scene.tail || (p.targetId ?? p.entityId) !== scene.tail.id) return;
      const source = p.sourceId ?? p.ownerId;
      if (source != null && String(source) !== String(state.playerId)) return;
      const tail = actor(state, scene.tail);
      if (!tail?.data?.pl40Tail || tail.alive === false) return;
      tail.data.wedged = false;
      if (tail.vel) tail.vel.x += 60;
    };
    on('tether:releaseRated', yank);
    on('tether:whipImpact', yank);
  },
  actors() {
    return {
      rock: {
        type: 'rock', mass: 900, radius: 30, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl40Rock: true, nonHostile: true, scanLabel: 'CRACKED ROCK' },
      },
      tail: {
        type: 'debris', mass: 140, radius: 11, collides: true,
        pos: { x: T.anchor.x + 26, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: {
          pl40Tail: true, tetherable: true, nonHostile: true,
          scanLabel: "SHIP'S TAIL — WEDGED", wedged: true,
        },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.freed) return;
    const rock = actor(state, scene.rock);
    const tail = actor(state, scene.tail);
    if (!rock?.pos || !rock.data?.pl40Rock || !tail?.data?.pl40Tail || tail.alive === false || !tail.pos) return;
    if (tail.vel) {
      if (tail.data.wedged === true) {
        tail.vel.x *= 0.8;
        tail.vel.z *= 0.8;
      }
      drift(tail, dt);
    }
    const separation = Math.hypot(tail.pos.x - rock.pos.x, tail.pos.z - rock.pos.z);
    if (separation >= T.freeSeparationWu && (tail.data.wedged !== true || playerAttached(state, tail))) {
      scene.freed = keep(this, receipt);
      tail.data.wedged = false;
      tail.data.scanLabel = "SHIP'S TAIL";
      if (this.bus) {
        this.bus.emit(PL40_FREED_EVENT, { tailId: tail.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl40_tail_salvage', label: 'HEAVY TAIL' });
        this.bus.emit('toast', { text: "Tail pulls free. Ship's log says it weighed twice what it should.", kind: 'good', ttl: 3.8 });
      }
    }
  },
});
