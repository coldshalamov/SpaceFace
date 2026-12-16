// PL-30 The Door — a heavy hull across the Sker lane approach. One word: "Toll." Pay, show
// Vane's mark, or try shoving it once and learn why they call it The Door.

import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL30_CHALLENGED_EVENT = 'plants:pl30:challenged';
export const PL30_PASSED_EVENT = 'plants:pl30:passed';
export const PL30_SHOVED_BACK_EVENT = 'plants:pl30:shovedBack';
export const PL30_PAY_EVENT = 'plants:pl30:pay';

export const PL30_TUNING = Object.freeze({
  plId: 'pl30',
  anchor: { x: -640, z: -480 },
  activationRadiusWu: 560,
  challengeRangeWu: 220,
  tollCr: 250,
  doorMass: 480,
  vaneRepMin: 25,
});

function hasVaneMark(state) {
  if (state.player && state.player.marks && state.player.marks.vane) return true;
  if (state.world && state.world.vaneMark) return true;
  const rep = state.world && state.world.factionRep;
  if (rep && typeof rep === 'object') {
    const v = Number(rep.vane != null ? rep.vane : rep.sker);
    if (Number.isFinite(v) && v >= PL30_TUNING.vaneRepMin) return true;
  }
  return false;
}

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL30_SECTOR = 'sector_sker_haven';
// The Door's berth is authored sector-local; live positions are galactic-global.
const ANCHOR = Object.freeze(sectorLocalToGlobalForSector(PL30_TUNING.anchor, PL30_SECTOR));
// A new or loaded world has discarded the Door, so its latches go with it.
const WORLD_REPLACED = Object.freeze(['game:new', 'game:newGame', 'save:loaded']);

export const pl30TheDoorToll = {
  modes: ['flight'],
  sectors: Object.freeze([PL30_SECTOR]),
  name: 'plants30',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._doorId = null;
    this._challenged = false;
    this._passed = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on(PL30_PAY_EVENT, () => this._payToll());
    for (const event of WORLD_REPLACED) on(event, () => this._reset());
    on('physics:impact', (p) => this._onImpact(p));
  },

  _reset() {
    this._spawned = false;
    this._doorId = null;
    this._challenged = false;
    this._passed = false;
  },

  // Entity ids are recycled, so the remembered id counts only while it still names the Door.
  _door(s) {
    const door = this._doorId != null && s.entities ? s.entities.get(this._doorId) : null;
    return door && door.alive !== false && door.data && door.data.pl30TheDoor === true ? door : null;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL30_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL30_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - ANCHOR.x, player.pos.z - ANCHOR.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const door = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: T.doorMass, radius: 18,
        pos: { ...ANCHOR }, vel: { x: 0, z: 0 },
        data: { pl30TheDoor: true, nonHostile: true, scanLabel: 'THE DOOR' },
      });
      if (door && door.id != null) this._doorId = door.id;
      return;
    }

    const door = this._door(state);
    if (!door || !door.pos) return;
    const dist = Math.hypot(player.pos.x - door.pos.x, player.pos.z - door.pos.z);

    // The one word.
    if (!this._challenged && !this._passed && dist <= T.challengeRangeWu) {
      this._challenged = true;
      if (this.bus) {
        this.bus.emit(PL30_CHALLENGED_EVENT, { t: now });
        this.bus.emit('toast', { text: 'Toll.', kind: 'info', ttl: 3.0 });
      }
    }

    // Vane's mark passes free, once challenged.
    if (this._challenged && !this._passed && hasVaneMark(state)) {
      this._pass(door, 'vane_mark', now);
    }
  },

  _payToll() {
    const s = this.state;
    if (!s || this._passed || !this._challenged) return;
    const door = this._door(s);
    if (!door) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    // Credits leave through the single writer; the Door steps aside on receipt.
    if (this.bus) {
      this.bus.emit('economy:chargeCredits', { amount: PL30_TUNING.tollCr, reason: 'pl30_door_toll', label: 'THE DOOR' });
    }
    this._pass(door, 'paid', now);
  },

  _pass(door, method, now) {
    if (this._passed) return;
    this._passed = true;
    if (door.pos) door.pos.z += 120; // steps aside off the lane line
    if (this.bus) {
      this.bus.emit(PL30_PASSED_EVENT, { method, t: now });
      if (method === 'vane_mark') {
        this.bus.emit('toast', { text: "Vane's mark. Go through.", kind: 'good', ttl: 3.0 });
      } else if (method === 'paid') {
        this.bus.emit('toast', { text: 'The Door steps aside.', kind: 'good', ttl: 2.8 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._passed || this._doorId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._doorId && bId !== this._doorId) return;
    const otherId = aId === this._doorId ? bId : aId;
    if (String(otherId) !== String(s.playerId)) return;
    const door = this._door(s);
    if (!door) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    // The Door barely budges. The player learns.
    const player = s.entities && s.entities.get(s.playerId);
    if (player && player.pos && door.pos) {
      const dx = player.pos.x - door.pos.x;
      const dz = player.pos.z - door.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      queuePhysicsImpulse(player, { x: (dx / d) * 140, z: (dz / d) * 140 }, { source: 'plants:pl30:shovedBack' });
    }
    if (this.bus) {
      this.bus.emit(PL30_SHOVED_BACK_EVENT, { t: now });
      this.bus.emit('toast', { text: "The Door doesn't move.", kind: 'warn', ttl: 2.8 });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._reset();
  },
};
