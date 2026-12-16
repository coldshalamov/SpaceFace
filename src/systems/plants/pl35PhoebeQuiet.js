// PL-35 The Quiet — Phoebe keeps a quiet harbor, and during the Quiet a boost makes every lamp
// in the harbor turn on you. Sit still afterward and Keeper Aud lets it pass.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL35_LAMPS_TURNED_EVENT = 'plants:pl35:lampsTurned';
export const PL35_SETTLED_EVENT = 'plants:pl35:settled';

export const PL35_TUNING = Object.freeze({
  plId: 'pl35',
  dockPos: Object.freeze(sectorLocalToGlobalForSector({ x: 0, z: 0 }, 'sector_phoebe_echo')),
  harborRadiusWu: 750,
  boostSpeedWuS: 65,
  quietCycleS: 120,
  quietWindowS: 60,
  settleHoldS: 5,
  settleMaxSpeedWuS: 8,
  harborShipCount: 4,
});

export function pl35QuietActive(state) {
  if (state.world && state.world.phoebeQuietActive === false) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : 0;
  return (now % PL35_TUNING.quietCycleS) < PL35_TUNING.quietWindowS;
}

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL35_SECTOR = 'sector_phoebe_echo';

export const pl35PhoebeQuiet = {
  modes: ['flight'],
  sectors: Object.freeze([PL35_SECTOR]),
  name: 'plants35',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._shipIds = [];
    this._glaring = false;
    this._glareAt = -Infinity;
    this._stillS = 0;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL35_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL35_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.dockPos.x, player.pos.z - T.dockPos.z) > T.harborRadiusWu + 200) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < T.harborShipCount; i++) {
        const angle = (i / T.harborShipCount) * Math.PI * 2;
        const ship = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 70, radius: 10,
          pos: { x: T.dockPos.x + Math.cos(angle) * 320, z: T.dockPos.z + Math.sin(angle) * 320 },
          vel: { x: 0, z: 0 },
          data: { pl35HarborShip: true, nonHostile: true, scanLabel: 'HARBOR SHIP', lampBearing: null },
        });
        if (ship && ship.id != null) this._shipIds.push(ship.id);
      }
      return;
    }

    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const inHarbor = Math.hypot(player.pos.x - T.dockPos.x, player.pos.z - T.dockPos.z) <= T.harborRadiusWu;
    const boosting = playerSpeed >= T.boostSpeedWuS || (state.input && state.input.boost === true);

    // The glare: boosting during the Quiet inside the harbor.
    if (!this._glaring && inHarbor && boosting && pl35QuietActive(state)) {
      this._glaring = true;
      this._glareAt = now;
      this._stillS = 0;
      for (const id of this._shipIds) {
        const ship = state.entities.get(id);
        if (!ship || ship.alive === false || !ship.pos || !ship.data) continue;
        ship.data.lampBearing = Math.atan2(player.pos.z - ship.pos.z, player.pos.x - ship.pos.x);
        ship.data.lampsOnPlayer = true;
      }
      if (this.bus) {
        this.bus.emit(PL35_LAMPS_TURNED_EVENT, { t: now });
        this.bus.emit('audio:sfx', { id: 'quiet_glare' });
        this.bus.emit('toast', { text: 'Every lamp in Phoebe harbor turns on you.', kind: 'warn', ttl: 3.6 });
      }
    }

    // Easing it: sit still under the lamps.
    if (this._glaring) {
      // Lamps track the player while the glare holds.
      for (const id of this._shipIds) {
        const ship = state.entities.get(id);
        if (!ship || ship.alive === false || !ship.pos || !ship.data || !ship.data.lampsOnPlayer) continue;
        ship.data.lampBearing = Math.atan2(player.pos.z - ship.pos.z, player.pos.x - ship.pos.x);
      }
      if (playerSpeed <= T.settleMaxSpeedWuS) {
        this._stillS += dt;
      } else {
        this._stillS = 0;
      }
      if (this._stillS >= T.settleHoldS) {
        this._glaring = false;
        for (const id of this._shipIds) {
          const ship = state.entities.get(id);
          if (ship && ship.data) ship.data.lampsOnPlayer = false;
        }
        if (this.bus) {
          this.bus.emit(PL35_SETTLED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Keeper Aud watches you cut thrust, and lets it pass.', kind: 'good', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._shipIds = [];
    this._glaring = false;
    this._glareAt = -Infinity;
    this._stillS = 0;
  },
};
