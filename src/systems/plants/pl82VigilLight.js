// PL-82 The vigil light — a lamp burning beside the Eunomia Graves, and Little Oda watching.
// Your wash can blow it out. Your Line can bring another flame. Oda notices both.

import { laneEncounter, laneSite, actor } from '../plantLane.js';

export const PL82_BLOWN_EVENT = 'plants:pl82:blownOut';
export const PL82_RELIT_EVENT = 'plants:pl82:relit';

export const PL82_TUNING = Object.freeze({
  plId: 'pl82',
  ...laneSite('sector_eunomia_gulf', -640, -720, 600),
  spareOffsetWu: 320,
  blowoutRangeWu: 140,
  boostSpeedWuS: 65,
  relightRangeWu: 80,
});

const T = PL82_TUNING;
export const pl82VigilLight = laneEncounter({
  name: 'plants82', site: T, needsVelocity: true,
  actors() {
    return {
      vigil: {
        type: 'prop', mass: 20, radius: 6, collides: false,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl82Vigil: true, nonHostile: true, scanLabel: 'VIGIL LIGHT', lit: true },
      },
      oda: {
        type: 'ship', team: 0, mass: 26, radius: 6,
        pos: { x: T.anchor.x + 40, z: T.anchor.z + 30 }, vel: { x: 0, z: 0 },
        data: { pl82Oda: true, nonHostile: true, scanLabel: 'LITTLE ODA' },
      },
      spare: {
        type: 'prop', mass: 20, radius: 6, collides: true,
        pos: { x: T.anchor.x + T.spareOffsetWu, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl82SpareLamp: true, tetherable: true, nonHostile: true, scanLabel: 'SPARE LAMP' },
      },
    };
  },

  step(scene, state, player, dt, now) {
    const vigil = actor(state, scene.vigil);
    if (!vigil?.data || !vigil.pos) return;

    // The wash: boosting close blows it out.
    if (!scene.blown && vigil.data.lit === true) {
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const boosting = playerSpeed >= T.boostSpeedWuS || (state.input && state.input.boost === true);
      if (boosting && Math.hypot(player.pos.x - vigil.pos.x, player.pos.z - vigil.pos.z) <= T.blowoutRangeWu) {
        scene.blown = true;
        vigil.data.lit = false;
        if (this.bus) {
          this.bus.emit(PL82_BLOWN_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Your wash blows out a vigil light. Little Oda watches.', kind: 'warn', ttl: 3.8 });
        }
      }
    }

    // The flame brought back.
    if (scene.blown && !scene.relit && vigil.data.lit === false) {
      const spare = actor(state, scene.spare);
      if (spare && spare.alive !== false && spare.pos
        && Math.hypot(spare.pos.x - vigil.pos.x, spare.pos.z - vigil.pos.z) <= T.relightRangeWu) {
        scene.relit = true;
        vigil.data.lit = true;
        spare.alive = false;
        state.world.pl82OdaApproved = true;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: spare.id, cause: 'plants:pl82:relight', t: now });
          this.bus.emit(PL82_RELIT_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Vigil light relit. Little Oda gives one quiet nod.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },
});
