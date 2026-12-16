// PL-31 The drill formation — three ships wheeling under the Dione gate ring with a fourth slot
// open. Hold the gap, matched speed, ten continuous seconds, and the formation counts you in.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL31_ACCEPTED_EVENT = 'plants:pl31:accepted';

export const PL31_TUNING = Object.freeze({
  plId: 'pl31',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 480, z: 520 }, 'sector_dione_lane')),
  activationRadiusWu: 620,
  wheelRadiusWu: 130,
  wheelSpeedWuS: 55,
  gapRangeWu: 95,
  speedMatchWuS: 25,
  holdRequiredS: 10,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL31_SECTOR = 'sector_dione_lane';

export const pl31DrillFormation = {
  modes: ['flight'],
  sectors: Object.freeze([PL31_SECTOR]),
  name: 'plants31',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._shipIds = [];
    this._holdS = 0;
    this._accepted = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL31_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL31_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < 3; i++) {
        const ship = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 40, radius: 8,
          pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
          data: { pl31DrillShip: true, slotIndex: i, nonHostile: true, scanLabel: 'DRILL FORMATION' },
        });
        if (ship && ship.id != null) this._shipIds.push(ship.id);
      }
      return;
    }

    // The wheel: three ships on a deterministic circle, slots 0..2; slot 3 is the open gap.
    const angularV = T.wheelSpeedWuS / T.wheelRadiusWu;
    const baseAngle = now * angularV;
    const slotAngle = (i) => baseAngle + (i * Math.PI / 2);
    const slotPos = (i) => ({
      x: T.anchor.x + Math.cos(slotAngle(i)) * T.wheelRadiusWu,
      z: T.anchor.z + Math.sin(slotAngle(i)) * T.wheelRadiusWu,
    });
    for (let i = 0; i < this._shipIds.length; i++) {
      const ship = state.entities.get(this._shipIds[i]);
      if (!ship || ship.alive === false || !ship.pos || !ship.vel) continue;
      const p = slotPos(i);
      // Tangential velocity of the wheel.
      ship.vel.x = -Math.sin(slotAngle(i)) * T.wheelSpeedWuS;
      ship.vel.z = Math.cos(slotAngle(i)) * T.wheelSpeedWuS;
      ship.pos.x = p.x;
      ship.pos.z = p.z;
    }

    if (this._accepted) return;

    // The open slot is index 3 on the same wheel.
    const gap = slotPos(3);
    const gapVel = {
      x: -Math.sin(slotAngle(3)) * T.wheelSpeedWuS,
      z: Math.cos(slotAngle(3)) * T.wheelSpeedWuS,
    };
    const distGap = Math.hypot(player.pos.x - gap.x, player.pos.z - gap.z);
    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const speedDiff = Math.abs(playerSpeed - T.wheelSpeedWuS);

    if (distGap <= T.gapRangeWu && speedDiff <= T.speedMatchWuS) {
      this._holdS += dt;
    } else {
      this._holdS = 0;
    }

    if (this._holdS >= T.holdRequiredS) {
      this._accepted = true;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl31FormationAccepted = true;
      if (this.bus) {
        this.bus.emit(PL31_ACCEPTED_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Again. With him.', kind: 'good', ttl: 3.4 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._shipIds = [];
    this._holdS = 0;
    this._accepted = false;
  },
};
