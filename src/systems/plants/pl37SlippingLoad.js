// PL-37 The slipping load — a hauler in Tethys whose back end is coming loose in the turn.
// Hold it through the turn and you get tipped in whatever already fell off.

import { laneEncounter, laneSite, actor, drift, playerAttached } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL37_HAILED_EVENT = 'plants:pl37:hailed';
export const PL37_HELPED_EVENT = 'plants:pl37:helped';

export const PL37_TUNING = Object.freeze({
  plId: 'pl37',
  ...laneSite('sector_tethys_junction', 960, 740, 620),
  hailRangeWu: 340,
  holdRangeWu: 120,
  holdRequiredS: 5,
  rewardCr: 750,
});

const T = PL37_TUNING;
export const pl37SlippingLoad = laneEncounter({
  name: 'plants37', site: T,
  actors() {
    return {
      hauler: {
        type: 'ship', team: 0, mass: 120, radius: 14,
        pos: { ...T.anchor }, vel: { x: 26, z: 0 },
        data: { pl37Hauler: true, nonHostile: true, scanLabel: 'SLIPPING HAULER' },
      },
      load: {
        type: 'debris', mass: 90, radius: 12, collides: true,
        pos: { x: T.anchor.x - 30, z: T.anchor.z + 8 }, vel: { x: 24, z: 3 },
        data: { pl37Load: true, tetherable: true, nonHostile: true, scanLabel: 'SLIPPING LOAD' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    const load = actor(state, scene.load);
    if (!load || load.alive === false || !load.pos || !load.vel) return;
    // The turn: the load swings wide and slips unless someone holds it.
    drift(load, dt);

    const dist = Math.hypot(player.pos.x - load.pos.x, player.pos.z - load.pos.z);
    if (!scene.hailed && dist <= T.hailRangeWu) {
      scene.hailed = true;
      if (this.bus) {
        this.bus.emit(PL37_HAILED_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Hold the back end, would you?', kind: 'info', ttl: 3.4 });
      }
    }

    if (scene.helped || !scene.hailed) return;
    const latched = playerAttached(state, load);
    const holding = latched || dist <= T.holdRangeWu;
    scene.holdS = holding ? (scene.holdS || 0) + dt : 0;

    if (scene.holdS >= T.holdRequiredS) {
      scene.helped = keep(this);
      load.data.heldThroughTurn = true;
      if (load.vel) { load.vel.z = 0; }
      if (this.bus) {
        this.bus.emit(PL37_HELPED_EVENT, { loadId: load.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl37_held_load', label: 'HAULER TIP' });
        this.bus.emit('toast', { text: 'Load held through the turn. Hauler tips what fell off.', kind: 'good', ttl: 3.6 });
      }
    }
  },
});
