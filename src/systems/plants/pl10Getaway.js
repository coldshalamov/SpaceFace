import { eventOnly } from '../plantSupport.js';

// PL-10 The getaway (+ PL-53 feed) — cross a sector gate latched to a freight string and the
// Static knows; do it wanted and the search loses your trail.
// Invariants: deterministic; event-driven; heat stays single-writer — the plant emits
// 'heat:searchLost' as a request on the existing heat bus seam, never writes heat state.

export const PL10_STOWAWAY_EVENT = 'plants:pl10:freightStowaway';
export const PL10_GETAWAY_EVENT = 'plants:pl10:getaway';

export function isFreightBody(entity) {
  if (!entity || !entity.data) return false;
  if (entity.data.freight === true || entity.data.container === true) return true;
  const t = entity.type;
  return t === 'freighter' || t === 'container' || t === 'cargo_hauler';
}

export const pl10Getaway = {
  modes: ['flight'],
  name: 'plants10',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('sector:enter', (p) => this._onSectorEnter(p));
  },

  update: eventOnly,

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
  },

  _onSectorEnter(p) {
    const s = this.state;
    if (!s || !this.bus) return;
    if (s.mode && s.mode !== 'flight') return;
    const tether = s.player && s.player.tether;
    if (!tether || tether.active !== true || tether.targetId == null) return;
    const target = s.entities && s.entities.get(tether.targetId);
    if (!isFreightBody(target)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const sectorId = (p && (p.sectorId || (p.sector && p.sector.id))) || (s.world && s.world.currentSectorId) || null;
    this.bus.emit(PL10_STOWAWAY_EVENT, { sectorId, targetId: target.id, t: now });
    const wanted = !!(s.player && s.player.heat && s.player.heat.wanted)
      || !!(s.heat && s.heat.wanted);
    if (wanted) {
      this.bus.emit(PL10_GETAWAY_EVENT, { sectorId, t: now });
      this.bus.emit('heat:searchLost', { reason: 'plants:pl10:getaway', sectorId, t: now });
    }
  },
};
