// PL-80 The scale cheater — a hull with its nose on the Nereid Scale, tipping the reading.
// Move them off it and the board flips back true. Fair Tobias has two words.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { queryTypes } from '../../core/entityQuery.js';
import { plantOwnsBody } from '../plantEntityViews.js';

export const PL80_CLEARED_EVENT = 'plants:pl80:cleared';

export const PL80_TUNING = Object.freeze({
  plId: 'pl80',
  scalePos: Object.freeze(sectorLocalToGlobalForSector({ x: 620, z: 620 }, 'sector_nereid_shoal')),
  activationRadiusWu: 560,
  clearDistanceWu: 70,
  rewardCr: 450,
});

export const pl80ScaleCheater = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_nereid_shoal']),
  name: 'plants80',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('save:loaded', () => this._resume());
    on('game:new', () => this._forget());
    on('game:newGame', () => this._forget());
  },

  _forget() {
    this._cheaterId = null;
    this._scaleId = null;
  },

  // Restore assigns fresh ids. The Scale's own reading records the paid crossing.
  _resume() {
    this._forget();
    const rows = queryTypes(this.state, ['ship', 'prop'], this._scratch ??= [], 'map');
    for (const row of rows) {
      if (!plantOwnsBody(this.state, row)) continue;
      if (row.data?.pl80Cheater === true) this._cheaterId = row.id;
      if (row.data?.pl80Scale === true) this._scaleId = row.id;
    }
    rows.length = 0;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_nereid_shoal') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL80_TUNING;

    if (this._scaleId == null && this._cheaterId == null) {
      if (Math.hypot(player.pos.x - T.scalePos.x, player.pos.z - T.scalePos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      const cheater = this.helpers.spawnEntity({
        type: 'ship', flags: { persistent: true }, team: 0, mass: 55, radius: 9,
        pos: { x: T.scalePos.x + 20, z: T.scalePos.z }, vel: { x: 0, z: 0 },
        data: { pl80Cheater: true, tetherable: true, scanLabel: 'SCALE HULL' },
      });
      if (cheater && cheater.id != null) this._cheaterId = cheater.id;
      const scale = this.helpers.spawnEntity({
        type: 'prop', flags: { persistent: true }, mass: 0, radius: 14, collides: false,
        pos: { ...T.scalePos }, vel: { x: 0, z: 0 },
        data: { pl80Scale: true, nonHostile: true, scanLabel: 'NEREID SCALE', readingTipped: true },
      });
      this._scaleId = scale?.id ?? null;
      return;
    }
    const scale = state.entities.get(this._scaleId);
    if (scale?.data?.pl80Scale !== true || scale.alive === false || !scale.data.readingTipped) return;

    const cheater = this._cheaterId != null && state.entities.get(this._cheaterId);
    if (cheater?.data?.pl80Cheater !== true || cheater.alive === false || !cheater.pos || !cheater.vel) return;
    cheater.pos.x += cheater.vel.x * dt;
    cheater.pos.z += cheater.vel.z * dt;

    // Off the scale through player action: direct shove or a latched haul.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(cheater.id) && String(att.actorId ?? att.ownerId) === String(state.playerId));
    const playerMovedIt = cheater.data.playerTouched === true || latched;
    const clearOfScale = Math.hypot(cheater.pos.x - T.scalePos.x, cheater.pos.z - T.scalePos.z) > T.clearDistanceWu;
    if (playerMovedIt && clearOfScale) {
      scale.data.readingTipped = false;
      if (this.bus) {
        this.bus.emit(PL80_CLEARED_EVENT, { cheaterId: cheater.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl80_scale_cleared', label: 'FAIR TOBIAS' });
        this.bus.emit('toast', { text: "Fair Tobias: 'Thank you.'", kind: 'good', ttl: 3.0 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._cheaterId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._cheaterId && bId !== this._cheaterId) return;
    const otherId = aId === this._cheaterId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const cheater = s.entities && s.entities.get(this._cheaterId);
    if (cheater?.data?.pl80Cheater === true && cheater.alive !== false) cheater.data.playerTouched = true;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._forget();
  },
};
