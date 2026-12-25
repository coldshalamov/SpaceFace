// PL-33 The funeral tow — a slow tow crosses Rib Street in Pallas and every lamp in the harbor
// dims. Dim yours and be nodded to. Boost past it and Rib Street remembers.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL33_RESPECTED_EVENT = 'plants:pl33:respected';
export const PL33_DISRESPECTED_EVENT = 'plants:pl33:disrespected';

export const PL33_TUNING = Object.freeze({
  plId: 'pl33',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 420, z: -660 }, 'sector_pallas_drift')),
  activationRadiusWu: 640,
  crossingLengthWu: 700,
  crossingSpeedWuS: 24,
  respectRadiusWu: 320,
  disrespectRadiusWu: 260,
  dimSpeedWuS: 15,
  disrespectSpeedWuS: 65,
  respectHoldS: 3,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL33_SECTOR = 'sector_pallas_drift';

export const pl33FuneralTow = {
  modes: ['flight'],
  sectors: Object.freeze([PL33_SECTOR]),
  name: 'plants33',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._towId = null;
    this._crossing = false;
    this._crossingDone = false;
    this._dimHoldS = 0;
    this._unsubs = [];
    // A new or loaded game recycles ids: the ones held here would name other bodies.
    const forget = () => {
      this._spawned = false;
      this._towId = null;
      this._crossing = false;
      this._crossingDone = false;
      this._dimHoldS = 0;
    };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) lifecycle.listenIfPresent(this)(event, forget);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL33_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL33_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const tow = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 130, radius: 14,
        pos: { x: T.anchor.x - T.crossingLengthWu / 2, z: T.anchor.z },
        vel: { x: T.crossingSpeedWuS, z: 0 },
        data: {
          pl33FuneralTow: true, nonHostile: true, scanLabel: 'FUNERAL TOW', lampsDimmed: true,
        },
      });
      if (tow && tow.id != null) this._towId = tow.id;
      this._crossing = true;
      return;
    }

    const tow = this._towId != null && state.entities.get(this._towId);
    if (!tow || tow.alive === false || !tow.pos) return;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});

    if (this._crossing && !this._crossingDone) {
      tow.pos.x += T.crossingSpeedWuS * dt;
      if (tow.pos.x >= T.anchor.x + T.crossingLengthWu / 2) {
        this._crossingDone = true;
      }

      const dist = Math.hypot(player.pos.x - tow.pos.x, player.pos.z - tow.pos.z);
      const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
      const quiet = (state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true)
        || (player.data && (player.data.cloaked === true || player.data.lampsOff === true))
        || player.quietMode === true || player.cloaked === true
        || (state.player && (state.player.quietMode === true || state.player.cloaked === true));

      // Disrespect: boosting past it close.
      if (world.pl33Disrespected !== true && world.pl33Respected !== true
        && dist <= T.disrespectRadiusWu && playerSpeed >= T.disrespectSpeedWuS) {
        world.pl33Disrespected = true;
        if (this.bus) {
          this.bus.emit(PL33_DISRESPECTED_EVENT, { t: now });
          this.bus.emit('toast', { text: "Rib Street remembers who didn't dim.", kind: 'warn', ttl: 3.6 });
        }
        return;
      }

      // Respect: lamps low while it passes.
      if (world.pl33Respected !== true && world.pl33Disrespected !== true
        && dist <= T.respectRadiusWu && (playerSpeed <= T.dimSpeedWuS || quiet)) {
        this._dimHoldS += dt;
        if (this._dimHoldS >= T.respectHoldS) {
          world.pl33Respected = true;
          if (this.bus) {
            this.bus.emit(PL33_RESPECTED_EVENT, { t: now });
            this.bus.emit('toast', { text: 'Rib Street nods as you dim your lamps.', kind: 'good', ttl: 3.6 });
          }
        }
      } else {
        this._dimHoldS = 0;
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._towId = null;
    this._crossing = false;
    this._crossingDone = false;
    this._dimHoldS = 0;
  },
};
