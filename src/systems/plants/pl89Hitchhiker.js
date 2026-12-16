// PL-89 Hitchhiker — a pod at the Tethys gate with one lamp held out. Tow it across
// to another town and it pays the only way it can: a rumour, pencilled on your Chart.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL89_RUMOUR_EVENT = 'plants:pl89:rumourMarked';

export const PL89_TUNING = Object.freeze({
  plId: 'pl89',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1160, z: -640 }, 'sector_tethys_junction')),
  homeSector: 'sector_tethys_junction',
  activationRadiusWu: 560,
  handoffRangeWu: 400,
  maxPencilMarks: 12,
});

export const pl89Hitchhiker = {
  modes: ['flight'],
  name: 'plants89',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._podId = null;
    this._paidOut = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL89_TUNING;

    if (!this._spawned) {
      if (sectorId !== T.homeSector) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const pod = this.helpers.spawnEntity({
        type: 'pod', mass: 34, radius: 8, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl89Hitchhiker: true, tetherable: true, nonHostile: true, scanLabel: 'HITCHHIKER POD', lampHeldOut: true },
      });
      if (pod && pod.id != null) this._podId = pod.id;
      return;
    }

    if (this._paidOut) return;
    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos) return;
    // The gate handoff: crossed out of Tethys, still close aboard.
    if (sectorId && sectorId !== T.homeSector) {
      const dist = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      if (dist <= T.handoffRangeWu) {
        this._paidOut = true;
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        const marks = (world.chartPencilMarks = Array.isArray(world.chartPencilMarks) ? world.chartPencilMarks : []);
        if (marks.length < T.maxPencilMarks) {
          marks.push({ kind: 'rumour', sector: sectorId, t: now });
        }
        pod.data.lampHeldOut = false;
        pod.data.rumourPaid = true;
        if (this.bus) {
          this.bus.emit(PL89_RUMOUR_EVENT, { sector: sectorId, t: now });
          this.bus.emit('toast', { text: 'Hitchhiker pays with a rumour — a pencil mark appears on your Chart.', kind: 'good', ttl: 4.2 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._podId = null;
    this._paidOut = false;
  },
};
