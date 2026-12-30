// PL-93 KILN 7 — a weathered wreck in the Foundry's Scrap Yard with that painted on it.
// Tow it to the Forge pad and Kiln says nothing at all for one whole round.

import * as lifecycle from '../plantLifecycle.js';
import { looseBodyHull } from '../../data/combatDefs.js';
import { SWARM_FLOOR_PLANS } from '../../data/swarmFloor.js';
import { activeFoundryHall } from '../foundryHallRuntime.js';

export const PL93_SILENCED_EVENT = 'plants:pl93:kilnSilenced';

export const PL93_TUNING = Object.freeze({
  plId: 'pl93',
  // On open floor north of the start court, off the pack's way in: at its old mark it lay in the
  // gatehouse door and corked it, so round one's Wasps never came out.
  wreckOffset: { x: -230, z: 60 },
  forgeRangeWu: 110,
});

export const pl93KilnSeven = {
  modes: ['swarm'],
  name: 'plants93',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('run:ended', () => this._resetRun());
  },

  _resetRun() {
    this._spawned = false;
    this._wreckId = null;
    this._silenced = false;
  },

  update(dt, state) {
    if (this._silenced) return;
    const hall = activeFoundryHall(state);
    if (!hall || state.run.phase === 'ended' || state.run.phase === 'victory') return;
    const anchor = hall.at;
    const T = PL93_TUNING;

    if (!this._spawned) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      const wreck = this.helpers.spawnEntity({
        type: 'wreck', mass: 120, radius: 16, collides: true,
        hull: looseBodyHull(120), hullMax: looseBodyHull(120), // it is towed through the round's gunfire
        pos: { x: anchor.x + T.wreckOffset.x, z: anchor.z + T.wreckOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl93KilnSeven: true, tetherable: true, nonHostile: true, scanLabel: 'KILN 7' },
      });
      if (wreck && wreck.id != null) {
        this._spawned = true;
        this._wreckId = wreck.id;
      }
      return;
    }

    const wreck = this._wreckId != null && state.entities && state.entities.get(this._wreckId);
    if (!wreck || wreck.alive === false || !wreck.pos) return;
    const forge = SWARM_FLOOR_PLANS.helios_core.forge;
    const dx = wreck.pos.x - (anchor.x + forge.dx);
    const dz = wreck.pos.z - (anchor.z + forge.dz);
    if (Math.hypot(dx, dz) <= T.forgeRangeWu) {
      this._silenced = true;
      const untilWave = (state.run.wave || 1) + 1;
      const telemetry = state.run.telemetry;
      if (telemetry && Object.getPrototypeOf(telemetry) === Object.prototype) telemetry.kilnSilentUntilWave = untilWave;
      wreck.data.deliveredToForge = true;
      if (this.bus) {
        this.bus.emit(PL93_SILENCED_EVENT, { untilWave });
        this.bus.emit('toast', { text: 'KILN 7 reaches the Forge. Kiln goes completely quiet for a round.', kind: 'info', ttl: 4.5 });
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._resetRun();
  },
};
