// PL-29 The crate dice — two hulls opposite a tumbling crate in Sker, rolling it on a rhythm.
// Touch the roll and each one swears it was the other.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL29_ROLL_EVENT = 'plants:pl29:roll';
export const PL29_BLAMED_EVENT = 'plants:pl29:blamedEachOther';

export const PL29_TUNING = Object.freeze({
  plId: 'pl29',
  cratePos: Object.freeze(sectorLocalToGlobalForSector({ x: 520, z: -580 }, 'sector_sker_haven')),
  activationRadiusWu: 520,
  rollRhythmS: 5,
  disturbMinSpeedWuS: 16,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL29_SECTOR = 'sector_sker_haven';

export const pl29CrateDice = {
  modes: ['flight'],
  sectors: Object.freeze([PL29_SECTOR]),
  name: 'plants29',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._crateId = null;
    this._hullIds = [];
    this._nextRollAt = 0;
    this._rollCount = 0;
    this._blamed = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onDisturb(p, 'physics:impact'));
    on('tether:whipImpact', (p) => this._onDisturb(p, 'tether:whipImpact'));
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL29_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL29_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.cratePos.x, player.pos.z - T.cratePos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const crate = this.helpers.spawnEntity({
        type: 'debris', mass: 20, radius: 7, collides: true,
        pos: { ...T.cratePos }, vel: { x: 0, z: 0 },
        data: { pl29Crate: true, tetherable: true, nonHostile: true, scanLabel: 'DICE CRATE' },
      });
      if (crate && crate.id != null) this._crateId = crate.id;
      for (let i = 0; i < 2; i++) {
        const hull = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 45, radius: 9,
          pos: { x: T.cratePos.x + (i === 0 ? -90 : 90), z: T.cratePos.z },
          vel: { x: 0, z: 0 },
          data: { pl29Player: true, hullIndex: i, nonHostile: true, scanLabel: 'DICE PLAYER' },
        });
        if (hull && hull.id != null) this._hullIds.push(hull.id);
      }
      this._nextRollAt = now + T.rollRhythmS;
      return;
    }

    // The roll rhythm: the crate tumbles, the hulls watch the tumble.
    if (!this._blamed && now >= this._nextRollAt) {
      this._nextRollAt = now + T.rollRhythmS;
      this._rollCount++;
      const crate = this._crateId != null && state.entities.get(this._crateId);
      if (crate && crate.alive !== false && crate.vel) {
        crate.vel.x = (this._rollCount % 2 === 0 ? 6 : -6);
        crate.vel.z = (this._rollCount % 3 === 0 ? 5 : -5);
      }
      if (this.bus) this.bus.emit(PL29_ROLL_EVENT, { roll: this._rollCount, t: now });
    }
  },

  _onDisturb(p, source) {
    const s = this.state;
    if (!s || !p || this._blamed || this._crateId == null) return;
    let closing;
    if (source === 'tether:whipImpact') {
      // Only the player's own whip is recorded: the crate is the swung mass or what it struck.
      if (p.targetId !== this._crateId && p.victimId !== this._crateId) return;
      closing = Number(p.relSpeed) || 0;
    } else {
      if (p.aId !== this._crateId && p.bId !== this._crateId) return;
      const playerInvolved = String(p.aId) === String(s.playerId) || String(p.bId) === String(s.playerId);
      if (!playerInvolved) return;
      closing = Number(p.preSolveClosingSpeed) || 0;
    }
    if (closing < PL29_TUNING.disturbMinSpeedWuS) return;
    this._blamed = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    // Each hull shoves off at the other.
    if (s.entities) {
      const hulls = this._hullIds.map((id) => s.entities.get(id)).filter((h) => h && h.alive !== false && h.vel);
      if (hulls.length === 2) {
        hulls[0].vel.x = 26; hulls[1].vel.x = -26;
      }
    }
    if (this.bus) {
      this.bus.emit(PL29_BLAMED_EVENT, { crateId: this._crateId, source, t: now });
      this.bus.emit('toast', { text: '"Hey! You touched the roll!" — "Wasn\'t me!"', kind: 'info', ttl: 3.4 });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._crateId = null;
    this._hullIds = [];
    this._rollCount = 0;
    this._blamed = false;
  },
};
