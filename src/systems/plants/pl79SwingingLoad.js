// PL-79 The swinging load — a heavy mass penduluming across the Hyperion Cut on a deterministic
// swing. Time the gap, or put a Line on it and take the swing out of it.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL79_TIMED_EVENT = 'plants:pl79:timedPass';
export const PL79_CAUGHT_EVENT = 'plants:pl79:caught';

export const PL79_TUNING = Object.freeze({
  plId: 'pl79',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -680, z: -620 }, 'sector_hyperion_cut')),
  activationRadiusWu: 600,
  swingAmplitudeWu: 140,
  swingRate: 0.9,
  loadMass: 130,
  passBandWu: 60,
  catchHoldS: 3,
  rewardCr: 600,
});

export const pl79SwingingLoad = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_hyperion_cut']),
  name: 'plants79',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._loadId = null;
    this._catchHoldS = 0;
    this._caught = false;
    this._timed = false;
    this._swingPhase = 0;
    this._swingAmp = PL79_TUNING.swingAmplitudeWu;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_hyperion_cut') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL79_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const load = this.helpers.spawnEntity({
        type: 'debris', mass: T.loadMass, radius: 12, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl79Load: true, tetherable: true, nonHostile: true, scanLabel: 'SWINGING LOAD' },
      });
      if (load && load.id != null) this._loadId = load.id;
      return;
    }

    const load = this._loadId != null && state.entities.get(this._loadId);
    if (!load || load.alive === false || !load.pos || !load.vel) return;

    // The pendulum: deterministic swing, damped while the player holds the Line on it.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(load.id) && String(att.ownerId) === String(state.playerId));
    if (latched && !this._caught) {
      this._swingAmp = Math.max(0, this._swingAmp - 60 * dt);
      this._catchHoldS += dt;
      if (this._catchHoldS >= T.catchHoldS && this._swingAmp <= 20) {
        this._caught = keep(this);
        load.data.steadied = true;
        if (this.bus) {
          this.bus.emit(PL79_CAUGHT_EVENT, { loadId: load.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl79_load_caught', label: 'CUT ANCHOR' });
          this.bus.emit('toast', { text: 'Load caught and steadied on the Cut anchor.', kind: 'good', ttl: 3.4 });
        }
      }
    } else if (!latched) {
      this._catchHoldS = 0;
    }

    this._swingPhase = now * T.swingRate;
    const swingX = this._caught ? 0 : Math.sin(this._swingPhase) * this._swingAmp;
    load.pos.x = T.anchor.x + swingX;
    load.pos.z = T.anchor.z;
    if (load.vel) {
      load.vel.x = this._caught ? 0 : Math.cos(this._swingPhase) * this._swingAmp * T.swingRate;
      load.vel.z = 0;
    }

    // The timed pass: crossing the Cut center while the load is far from center.
    if (!this._timed && !this._caught) {
      const playerCrossing = Math.abs(player.pos.z - T.anchor.z) <= T.passBandWu
        && Math.abs(player.pos.x - T.anchor.x) <= 40;
      const loadFar = Math.abs(swingX) >= 90;
      if (playerCrossing && loadFar) {
        this._timed = true;
        if (this.bus) {
          this.bus.emit(PL79_TIMED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Clean timing under the Cut load.', kind: 'good', ttl: 3.0 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._loadId = null;
    this._catchHoldS = 0;
    this._caught = false;
    this._timed = false;
  },
};
