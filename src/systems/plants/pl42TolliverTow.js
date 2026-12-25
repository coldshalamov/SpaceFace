// PL-42 Tolliver's tow — Tolliver hauling a ship whose pilot is still in the seat and not quiet
// about it. Help the tower, help the towed, or stay out of it.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL42_TOLLIVER_EVENT = 'plants:pl42:helpedTolliver';
export const PL42_PILOT_EVENT = 'plants:pl42:helpedPilot';

export const PL42_TUNING = Object.freeze({
  plId: 'pl42',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 840, z: -760 }, 'sector_charon_expanse')),
  activationRadiusWu: 620,
  dockDir: { x: 1, z: 0 },
  helpPushDistanceWu: 200,
  freeDistanceWu: 180,
  rewardCr: 550,
  complainIntervalS: 9,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL42_SECTOR = 'sector_charon_expanse';

export const pl42TolliverTow = {
  modes: ['flight'],
  sectors: Object.freeze([PL42_SECTOR]),
  name: 'plants42',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._spawned = false;
    this._tolliverId = null;
    this._towedId = null;
    this._startPos = null;
    this._resolved = false;
    this._nextComplainAt = 0;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('tether:cut', (p) => this._onCut(p));
    on('tether:broken', (p) => this._onCut(p));
    // A new or loaded game recycles ids: the ones held here would name other bodies. Loading is
    // not a way to be paid twice, so only another game opens a resolved tow again.
    const forget = () => {
      this._spawned = this._resolved;
      this._tolliverId = null;
      this._towedId = null;
      this._startPos = null;
    };
    on('save:loaded', forget);
    for (const event of ['game:new', 'game:newGame']) {
      on(event, () => { this._resolved = false; forget(); });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL42_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL42_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const tolliver = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 110, radius: 13,
        pos: { ...T.anchor }, vel: { x: 14, z: 0 },
        data: { pl42Tolliver: true, nonHostile: true, scanLabel: 'TOLLIVER' },
      });
      if (tolliver && tolliver.id != null) this._tolliverId = tolliver.id;
      const towed = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 70, radius: 10,
        pos: { x: T.anchor.x - 46, z: T.anchor.z + 10 }, vel: { x: 14, z: 0 },
        data: { pl42TowedShip: true, nonHostile: true, scanLabel: 'TOWED SHIP', towLineIntact: true },
      });
      if (towed && towed.id != null) {
        this._towedId = towed.id;
        this._startPos = { x: towed.pos.x, z: towed.pos.z };
      }
      this._nextComplainAt = now + 3;
      return;
    }
    if (this._resolved) return;

    const towed = this._towedId != null && state.entities.get(this._towedId);
    // The stamp too: a body id can come round again after a sector jump.
    if (!towed || towed.alive === false || !towed.pos || !towed.vel || !towed.data?.pl42TowedShip) return;

    // The pilot, on open radio, periodically.
    if (now >= this._nextComplainAt) {
      this._nextComplainAt = now + T.complainIntervalS;
      if (this.bus) this.bus.emit('toast', { text: 'Still in the seat here, Tolliver!', kind: 'info', ttl: 2.8 });
    }

    // The tow crawls dockward while the line holds.
    if (towed.data.towLineIntact !== false) {
      towed.pos.x += towed.vel.x * dt * 0.6;
      towed.pos.z += towed.vel.z * dt * 0.6;
    } else {
      towed.pos.x += towed.vel.x * dt;
      towed.pos.z += towed.vel.z * dt;
    }

    // Helped the pilot: towed ship pulled free of the tow line.
    const sep = this._startPos ? {
      x: towed.pos.x - this._startPos.x, z: towed.pos.z - this._startPos.z,
    } : { x: 0, z: 0 };
    const lateral = Math.abs(sep.z);
    const playerNear = Math.hypot(player.pos.x - towed.pos.x, player.pos.z - towed.pos.z) <= 160;
    if (playerNear && lateral >= T.freeDistanceWu) {
      this._resolved = true;
      if (this.bus) {
        this.bus.emit(PL42_PILOT_EVENT, { towedId: towed.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl42_freed_pilot', label: 'GRATEFUL PILOT' });
        this.bus.emit('toast', { text: "Pilot breaks free: 'Owe you one!'", kind: 'good', ttl: 3.2 });
      }
      return;
    }

    // Helped Tolliver: ship pushed well dockward of where the tow started.
    if (playerNear && sep.x >= T.helpPushDistanceWu) {
      this._resolved = true;
      if (this.bus) {
        this.bus.emit(PL42_TOLLIVER_EVENT, { towedId: towed.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl42_helped_tolliver', label: 'TOLLIVER' });
        this.bus.emit('toast', { text: 'Tolliver flashes a grateful lamp.', kind: 'good', ttl: 3.0 });
      }
    }
  },

  _onCut(p) {
    const s = this.state;
    if (!s || !p || this._towedId == null) return;
    const matches = (id) => id != null && (id === this._towedId || id === this._tolliverId);
    if (!matches(p.targetId) && !matches(p.ownerId) && !matches(p.actorId)) return;
    const towed = s.entities && s.entities.get(this._towedId);
    if (towed && towed.data) towed.data.towLineIntact = false;
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._tolliverId = null;
    this._towedId = null;
    this._startPos = null;
    this._resolved = false;
  },
};
