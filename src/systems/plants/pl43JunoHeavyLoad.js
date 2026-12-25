// PL-43 Juno's heavy load — Juno Castellane with more haul than ship. Put your Line on the other
// side and she splits it with you — and the scorch marks remember (feeds PL-20 directly).
// Walk away and she manages it herself, and the whole dock hears how.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL43_SPLIT_EVENT = 'plants:pl43:helpedAndSplit';
export const PL43_SOLO_EVENT = 'plants:pl43:managedAlone';

export const PL43_TUNING = Object.freeze({
  plId: 'pl43',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1180, z: -920 }, 'sector_ceres_belt')),
  activationRadiusWu: 640,
  sightRangeWu: 500,
  abandonRangeWu: 750,
  haulDistanceWu: 220,
  rewardCr: 1000,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL43_SECTOR = 'sector_ceres_belt';

export const pl43JunoHeavyLoad = {
  modes: ['flight'],
  sectors: Object.freeze([PL43_SECTOR]),
  name: 'plants43',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._junoId = null;
    this._loadId = null;
    this._sighted = false;
    this._latchPos = null;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL43_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL43_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const juno = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 95, radius: 12,
        pos: { ...T.anchor }, vel: { x: 8, z: 0 },
        data: { pl43Juno: true, nonHostile: true, scanLabel: 'JUNO CASTELLANE', pilotName: 'Juno Castellane' },
      });
      if (juno && juno.id != null) this._junoId = juno.id;
      const load = this.helpers.spawnEntity({
        type: 'debris', mass: 260, radius: 16, collides: true,
        pos: { x: T.anchor.x - 40, z: T.anchor.z + 12 }, vel: { x: 7, z: 0 },
        data: { pl43Load: true, tetherable: true, nonHostile: true, scanLabel: 'OVERLOADED HAUL' },
      });
      if (load && load.id != null) this._loadId = load.id;
      return;
    }
    if (this._resolved) return;

    const juno = this._junoId != null && state.entities.get(this._junoId);
    const load = this._loadId != null && state.entities.get(this._loadId);
    if (!load || load.alive === false || !load.pos || !load.vel) return;
    load.pos.x += load.vel.x * dt;
    load.pos.z += load.vel.z * dt;

    const distPlayer = Math.hypot(player.pos.x - load.pos.x, player.pos.z - load.pos.z);
    if (!this._sighted && distPlayer <= T.sightRangeWu) this._sighted = true;

    // Latched alongside: the haul speeds up and the split counts the distance.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(load.id) && String(att.ownerId) === String(state.playerId));
    if (latched && !this._latchPos) {
      this._latchPos = { x: load.pos.x, z: load.pos.z };
    }
    if (this._latchPos && (latched || distPlayer <= 150)) {
      const hauled = Math.hypot(load.pos.x - this._latchPos.x, load.pos.z - this._latchPos.z);
      if (hauled >= T.haulDistanceWu) {
        this._resolved = keep(this);
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.junoJobTogether = true; // PL-20: the scorch marks update.
        if (this.bus) {
          this.bus.emit(PL43_SPLIT_EVENT, { loadId: load.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl43_juno_split', label: 'JUNO SPLIT' });
          this.bus.emit('toast', { text: 'Juno splits the haul with you.', kind: 'good', ttl: 3.4 });
        }
        return;
      }
    }

    // Walked away after seeing her: she manages, and the dock hears.
    if (this._sighted && distPlayer > T.abandonRangeWu) {
      this._resolved = true;
      if (this.bus) {
        this.bus.emit(PL43_SOLO_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Juno managed it herself — and told the whole dock.', kind: 'info', ttl: 3.6 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._junoId = null;
    this._loadId = null;
    this._sighted = false;
    this._latchPos = null;
    this._resolved = false;
  },
};
