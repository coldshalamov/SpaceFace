// PL-78 The folding stall — a Kepler stall folding shut with a customer's ship still inside.
// Your hull in the doorway buys them the seconds to back out.

import { laneEncounter, laneSite, actor } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL78_HELD_EVENT = 'plants:pl78:heldOpen';
export const PL78_FOLDED_EVENT = 'plants:pl78:foldedShut';

export const PL78_TUNING = Object.freeze({
  plId: 'pl78',
  ...laneSite('sector_kepler_scar', 720, -640, 560),
  closingTimeS: 10,
  doorRangeWu: 75,
  holdRequiredS: 4,
  rewardCr: 550,
});

const T = PL78_TUNING;
export const pl78FoldingStall = laneEncounter({
  name: 'plants78', site: T,
  actors() {
    return {
      stall: {
        type: 'prop', mass: 300, radius: 22, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl78Stall: true, nonHostile: true, scanLabel: 'FOLDING STALL' },
      },
      customer: {
        type: 'ship', team: 0, mass: 55, radius: 9,
        pos: { x: T.anchor.x - 10, z: T.anchor.z + 8 }, vel: { x: 0, z: 0 },
        data: { pl78Customer: true, nonHostile: true, scanLabel: 'CUSTOMER SHIP' },
      },
    };
  },

  enter(scene, now) {
    scene.closingAt = now + T.closingTimeS;
    scene.holdS = 0;
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const stall = actor(state, scene.stall);
    const customer = actor(state, scene.customer);
    if (!stall?.pos || !customer || customer.alive === false) return;

    const distDoor = Math.hypot(player.pos.x - stall.pos.x, player.pos.z - stall.pos.z);
    const holding = distDoor <= T.doorRangeWu;
    if (holding) scene.holdS += dt;
    else scene.holdS = 0;

    if (scene.holdS >= T.holdRequiredS) {
      scene.resolved = keep(this);
      // The customer backs clear while you hold it.
      if (customer.pos) { customer.pos.x -= 120; }
      if (customer.data) customer.data.backedClear = true;
      if (stall.data) stall.data.heldOpen = true;
      if (this.bus) {
        this.bus.emit(PL78_HELD_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl78_stall_held', label: 'STALLHOLDER' });
        this.bus.emit('toast', { text: 'Customer backs clear. Stallholder waves thanks.', kind: 'good', ttl: 3.4 });
      }
      return;
    }

    if (now >= scene.closingAt) {
      scene.resolved = true;
      if (stall.data) stall.data.foldedShut = true;
      if (this.bus) this.bus.emit(PL78_FOLDED_EVENT, { t: now });
    }
  },
});
