// PL-26 The sleeping tug — a miner asleep at the stick in Mouth Four, Ceres. One honest bump
// and he is up. He is up.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL26_WOKE_EVENT = 'plants:pl26:wokeUp';

export const PL26_TUNING = Object.freeze({
  plId: 'pl26',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -720, z: -640 }, 'sector_ceres_belt')),
  activationRadiusWu: 560,
  wakeMinClosingWuS: 6,
  contactRangeWu: 34,
  wakeSpeedWuS: 30,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL26_SECTOR = 'sector_ceres_belt';

export const pl26SleepingTug = {
  modes: ['flight'],
  sectors: Object.freeze([PL26_SECTOR]),
  name: 'plants26',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._tugId = null;
    this._awake = false;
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
    if ((state.world && state.world.currentSectorId) !== PL26_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL26_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const tug = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 110, radius: 13,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl26SleepingTug: true, nonHostile: true, scanLabel: 'MOUTH FOUR TUG' },
      });
      if (tug && tug.id != null) this._tugId = tug.id;
      return;
    }

    const tug = this._tugId != null && state.entities.get(this._tugId);
    if (!tug || tug.alive === false || !tug.pos || !tug.vel) return;

    if (!this._awake) {
      // Proximity contact: drifting into him slow counts too, if the closing speed is real.
      const dx = player.pos.x - tug.pos.x;
      const dz = player.pos.z - tug.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= T.contactRangeWu) {
        const closing = Math.hypot(player.vel.x || 0, player.vel.z || 0);
        if (closing >= T.wakeMinClosingWuS) this._wake(tug, now);
      }
    } else {
      // Awake: the tug trundles its slow circuit, jolt long forgotten.
      tug.pos.x += tug.vel.x * dt;
      tug.pos.z += tug.vel.z * dt;
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._awake || this._tugId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== this._tugId && bId !== this._tugId) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL26_TUNING.wakeMinClosingWuS) return;
    const tug = s.entities && s.entities.get(this._tugId);
    if (tug) this._wake(tug, Number.isFinite(s.simTime) ? s.simTime : 0);
  },

  _wake(tug, now) {
    if (this._awake) return;
    this._awake = true;
    if (tug.vel) { tug.vel.x = PL26_TUNING.wakeSpeedWuS; tug.vel.z = -PL26_TUNING.wakeSpeedWuS * 0.4; }
    if (tug.data) tug.data.asleep = false;
    if (this.bus) {
      this.bus.emit(PL26_WOKE_EVENT, { tugId: tug.id, t: now });
      this.bus.emit('toast', { text: "I'm up. I'm up.", kind: 'info', ttl: 2.8 });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._tugId = null;
    this._awake = false;
  },
};
