// PL-97 The honest scale — put any story cargo on the Scale at Nereid and it reads
// 12.4 over. Fair Tobias checks it twice and says nothing. (The echo of PL-16.)

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { PERSISTENT_FOOTPRINT } from '../cargoHold.js';
import { isPersistentCargo } from '../cargoReservations.js';

export const PL97_READ_EVENT = 'plants:pl97:readTwelvePointFour';

export const PL97_TUNING = Object.freeze({
  plId: 'pl97',
  scalePos: Object.freeze(sectorLocalToGlobalForSector({ x: 620, z: 620 }, 'sector_nereid_shoal')),
  sector: 'sector_nereid_shoal',
  hoverRangeWu: 110,
  overMass: 12.4,
});

function isPersistentStoryId(state, id) {
  if (typeof id !== 'string' || !id) return false;
  return isPersistentCargo(state, id) || PERSISTENT_FOOTPRINT.has(id);
}

function isStoryCargo(e, state) {
  if (!e || !e.data) return false;
  if (e.data.storyCargo === true || e.data.persistent === true) return true;
  if (isPersistentStoryId(state, e.data.commodityId)) return true;
  if (e.flags?.persistent === true
    && (e.type === 'payload' || e.type === 'pickup' || e.type === 'prop')
    && (e.data.story === true || e.data.storyTag != null || e.data.contractId != null)) return true;
  return false;
}

function playerCarriesStoryCargo(state) {
  const cargo = state.player && state.player.cargo;
  if (Array.isArray(cargo)) {
    for (const item of cargo) {
      if (item && (item.storyCargo === true || item.persistent === true || item.story === true)) return true;
    }
    return false;
  }
  if (cargo && typeof cargo === 'object') {
    if (cargo.items && typeof cargo.items === 'object') {
      for (const [id, qty] of Object.entries(cargo.items)) {
        if (Number(qty) > 0 && isPersistentStoryId(state, id)) return true;
      }
    }
    if (Array.isArray(cargo.slots)) {
      for (const slot of cargo.slots) {
        if (slot && Number(slot.qty) > 0 && isPersistentStoryId(state, slot.commodityId)) return true;
      }
    }
  }
  return false;
}

export const pl97HonestScale = {
  modes: ['flight'],
  sectors: Object.freeze([PL97_TUNING.sector]),
  name: 'plants97',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._read = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    // Once per game: another game or a loaded one has not been weighed yet.
    for (const name of ['game:new', 'game:newGame', 'save:loaded']) on(name, () => { this._read = false; });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL97_TUNING.sector) return;
    if (this._read) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = PL97_TUNING;

    // Story cargo physically on the Scale, or in the hold while hovering over it.
    let found = null;
    const list = state.entityList || [];
    for (const e of list) {
      if (!e || e.alive === false || !e.pos) continue;
      if (!isStoryCargo(e, state)) continue;
      if (Math.hypot(e.pos.x - T.scalePos.x, e.pos.z - T.scalePos.z) <= T.hoverRangeWu) { found = e; break; }
    }
    const playerHovering = Math.hypot(player.pos.x - T.scalePos.x, player.pos.z - T.scalePos.z) <= T.hoverRangeWu;
    if (!found && !(playerHovering && playerCarriesStoryCargo(state))) return;

    this._read = true;
    const baseMass = found ? (found.mass || 0) : 0;
    const measuredMass = baseMass + T.overMass;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl97TobiasSilentCheck = true;
    if (found && found.data) found.data.measuredMass = measuredMass;
    if (this.bus) {
      this.bus.emit(PL97_READ_EVENT, { measuredMass, baseMass, over: T.overMass });
      this.bus.emit('toast', { text: 'The Scale reads 12.4 over. Fair Tobias checks it twice and says nothing.', kind: 'info', ttl: 5 });
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._read = false;
  },
};
