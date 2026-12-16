// PL-71 The stalled cadet — one skiff out of the formation line in Dione, and Baig is counting.
// Get them back in the slot before four.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL71_COUNT_EVENT = 'plants:pl71:count';
export const PL71_SAVED_EVENT = 'plants:pl71:saved';
export const PL71_FAILED_EVENT = 'plants:pl71:failed';

export const PL71_TUNING = Object.freeze({
  plId: 'pl71',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 760, z: -740 }, 'sector_dione_lane')),
  activationRadiusWu: 600,
  slotOffset: { x: 0, z: 0 },
  stallOffset: { x: 90, z: 70 },
  slotRangeWu: 70,
  countCadenceS: 2.5,
  rewardCr: 350,
});

export const pl71StalledCadet = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_dione_lane']),
  name: 'plants71',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._cadetId = null;
    this._count = 0;
    this._nextCountAt = 0;
    this._resolved = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_dione_lane') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL71_TUNING;
    const slot = { x: T.anchor.x + T.slotOffset.x, z: T.anchor.z + T.slotOffset.z };

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const cadet = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 24, radius: 6,
        pos: { x: T.anchor.x + T.stallOffset.x, z: T.anchor.z + T.stallOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl71Cadet: true, nonHostile: true, scanLabel: 'STALLED CADET', tetherable: true },
      });
      if (cadet && cadet.id != null) this._cadetId = cadet.id;
      this._count = 1;
      this._nextCountAt = now + T.countCadenceS;
      if (this.bus) this.bus.emit(PL71_COUNT_EVENT, { count: 1, t: now });
      return;
    }
    if (this._resolved) return;

    const cadet = this._cadetId != null && state.entities.get(this._cadetId);
    if (!cadet || cadet.alive === false || !cadet.pos || !cadet.vel) return;
    cadet.pos.x += cadet.vel.x * dt;
    cadet.pos.z += cadet.vel.z * dt;
    cadet.vel.x *= 0.98;
    cadet.vel.z *= 0.98;

    // Baig counts.
    if (now >= this._nextCountAt && this._count < 4) {
      this._count++;
      this._nextCountAt = now + T.countCadenceS;
      if (this.bus) this.bus.emit(PL71_COUNT_EVENT, { count: this._count, t: now });
      if (this._count >= 4) {
        this._resolved = true;
        if (this.bus) {
          this.bus.emit(PL71_FAILED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Four. Lap again, cadet.', kind: 'info', ttl: 3.0 });
        }
        return;
      }
    }

    // Back in the slot in time.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(cadet.id) && String(att.ownerId) === String(state.playerId));
    const inSlot = Math.hypot(cadet.pos.x - slot.x, cadet.pos.z - slot.z) <= T.slotRangeWu;
    if (inSlot && (latched || cadet.data.playerNudged === true)) {
      this._resolved = true;
      if (this.bus) {
        this.bus.emit(PL71_SAVED_EVENT, { cadetId: cadet.id, count: this._count, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl71_cadet_saved', label: 'BAIG' });
        this.bus.emit('toast', { text: 'Cadet back in line on three. Baig squints, lets it go.', kind: 'good', ttl: 3.6 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._cadetId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._cadetId && bId !== this._cadetId) return;
    const otherId = aId === this._cadetId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const cadet = s.entities && s.entities.get(this._cadetId);
    if (cadet && cadet.data) cadet.data.playerNudged = true;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._cadetId = null;
    this._count = 0;
    this._resolved = false;
  },
};
