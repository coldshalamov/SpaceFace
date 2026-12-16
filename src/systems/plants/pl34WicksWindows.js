// PL-34 Wick's windows — one window lit in the Ashfall scar for every relief run finished.
// Count them. The landmark itself keeps the count, and a new light never goes unremarked.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL34_UPDATED_EVENT = 'plants:pl34:windowsUpdated';

export const PL34_TUNING = Object.freeze({
  plId: 'pl34',
  scarPos: Object.freeze(sectorLocalToGlobalForSector({ x: -380, z: 520 }, 'sector_ashfall_reach')),
});

function payloadIsAshfallRelief(p) {
  if (!p || typeof p !== 'object') return false;
  const hay = [p.sectorId, p.sector, p.missionId, p.contractId, p.kind, p.type, p.id]
    .filter((v) => v != null).map((v) => String(v).toLowerCase()).join(' ');
  return hay.includes('ashfall');
}

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL34_SECTOR = 'sector_ashfall_reach';

export const pl34WicksWindows = {
  modes: ['flight'],
  sectors: Object.freeze([PL34_SECTOR]),
  name: 'plants34',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._scarId = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('mission:completed', (p) => this._onRelief(p));
    on('contract:completed', (p) => this._onRelief(p));
    on('ashfall:reliefCompleted', () => this._onRelief({ sectorId: 'sector_ashfall_reach' }));
  },

  _world(state) {
    return (state.world = state.world && typeof state.world === 'object' ? state.world : {});
  },

  _onRelief(p) {
    const s = this.state;
    if (!s) return;
    if (!payloadIsAshfallRelief(p)) return;
    const world = this._world(s);
    world.pl34LitWindows = (Number(world.pl34LitWindows) || 0) + 1;
    this._announce(world.pl34LitWindows);
  },

  _announce(count) {
    const s = this.state;
    const now = s && Number.isFinite(s.simTime) ? s.simTime : 0;
    if (this.bus) {
      this.bus.emit(PL34_UPDATED_EVENT, { count, t: now });
      this.bus.emit('toast', { text: `Wick lights another window in the scar (${count} lit).`, kind: 'info', ttl: 3.4 });
    }
    // The landmark itself wears the count.
    if (s && s.entities && this._scarId != null) {
      const scar = s.entities.get(this._scarId);
      if (scar && scar.data) scar.data.litWindows = count;
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL34_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;

    // Wick's scar: a real landmark body in the reach, wearing the count.
    let scar = this._scarId != null && state.entities.get(this._scarId);
    if ((!scar || scar.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      scar = this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 26, collides: false,
        pos: { ...PL34_TUNING.scarPos }, vel: { x: 0, z: 0 },
        data: {
          pl34WicksScar: true, nonHostile: true, scanLabel: "WICK'S SCAR",
          litWindows: Number(state.world.pl34LitWindows) || 0,
        },
      });
      if (scar && scar.id != null) this._scarId = scar.id;
    }
    if (scar && scar.data) {
      const count = Number(state.world.pl34LitWindows) || 0;
      if (scar.data.litWindows !== count) scar.data.litWindows = count;
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._scarId = null;
  },
};
