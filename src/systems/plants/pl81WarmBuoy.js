// PL-81 The warm buoy — a Sedna chain buoy gone dark because a cold scavenger is perched on it.
// Shoo them off and it lights. Or bring a spare out and let them keep the warmth.

import { laneEncounter, laneSite, actor, drift } from '../plantLane.js';
import { keep } from '../plantSupport.js';

export const PL81_SHOOED_EVENT = 'plants:pl81:shooed';
export const PL81_SPARE_EVENT = 'plants:pl81:spareTowed';

export const PL81_TUNING = Object.freeze({
  plId: 'pl81',
  ...laneSite('sector_sedna_dark', 740, -680, 620),
  spareOffsetWu: 340,
  shooRangeWu: 95,
  spareGapRangeWu: 110,
  rewardCr: 700,
});

const T = PL81_TUNING;
export const pl81WarmBuoy = laneEncounter({
  name: 'plants81', site: T,
  actors() {
    return {
      buoy: {
        type: 'prop', mass: 90, radius: 10, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl81Buoy: true, nonHostile: true, scanLabel: 'CHAIN BUOY — DARK', lit: false },
      },
      scavenger: {
        type: 'ship', team: 0, mass: 30, radius: 6,
        pos: { x: T.anchor.x + 8, z: T.anchor.z - 6 }, vel: { x: 0, z: 0 },
        data: { pl81Scavenger: true, nonHostile: true, scanLabel: 'COLD SCAVENGER' },
      },
      spare: {
        type: 'prop', mass: 90, radius: 10, collides: true,
        pos: { x: T.anchor.x + T.spareOffsetWu, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl81SpareBuoy: true, tetherable: true, nonHostile: true, scanLabel: 'SPARE BUOY' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    if (scene.resolved) return;

    const buoy = actor(state, scene.buoy);
    const scavenger = actor(state, scene.scavenger);
    const spare = actor(state, scene.spare);
    if (!buoy?.data || !scavenger?.data) return;

    // Shooed: the player comes close enough that the scavenger hops off.
    if (scavenger.alive !== false && scavenger.pos && !scavenger.data.shooed) {
      if (Math.hypot(player.pos.x - scavenger.pos.x, player.pos.z - scavenger.pos.z) <= T.shooRangeWu) {
        scavenger.data.shooed = true;
        if (scavenger.vel) { scavenger.vel.x = 40; scavenger.vel.z = 25; }
        scene.resolved = true;
        buoy.data.lit = true;
        buoy.data.scanLabel = 'CHAIN BUOY';
        if (this.bus) {
          this.bus.emit(PL81_SHOOED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Scavenger hops off — the buoy lamp warms back up.', kind: 'good', ttl: 3.4 });
        }
        return;
      }
    }
    if (scavenger.pos && scavenger.vel && scavenger.data.shooed) {
      drift(scavenger, dt);
    }

    // The kind answer: the spare, towed into the gap, scavenger undisturbed.
    if (!spare?.data || spare.alive === false || !spare.pos || scavenger.data.shooed === true) return;
    const gap = Math.hypot(spare.pos.x - T.anchor.x, spare.pos.z - T.anchor.z);
    if (gap >= 30 && gap <= T.spareGapRangeWu + 40) {
      scene.resolved = keep(this);
      spare.data.lit = true;
      if (this.bus) {
        this.bus.emit(PL81_SPARE_EVENT, { spareId: spare.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl81_spare_buoy', label: 'CHAIN KEEPER' });
        this.bus.emit('toast', { text: 'Spare buoy lit beside the dark one — scavenger keeps the warmth.', kind: 'good', ttl: 3.8 });
      }
    }
  },
});
