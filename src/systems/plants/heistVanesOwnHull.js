// 13_JOBS_AND_HEISTS.md — Sker, Heist: Off the Line (wants Line Class VI).
// Boss Vane's own hull hangs on the last hook with Vane watching from the gantry. Any line
// lifts it, a Class VI at full pace; then sixty seconds decide what you are: run with it and be
// his enemy, or stand your ground and be his successor.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { heavyHaulPace } from '../../data/lineProgression.js';
import { holdPlantOffer } from './plantOffer.js';

export const J13_VANES_HULL_SETTLED = 'jobs13:vanesHull:settled';

export const J13_VANES_HULL_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1380, z: 1260 }, 'sector_sker_haven')),
  sector: 'sector_sker_haven',
  activationRadiusWu: 640,
  wantsLineClass: 6,
  liftWu: 180,
  reckoningS: 60,
  runClearWu: 440,
  holdGroundWu: 260,
  enemyPayCr: 14000,
  successorPayCr: 12000,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

export const heistVanesOwnHull = {
  modes: ['flight'],
  sectors: Object.freeze([J13_VANES_HULL_TUNING.sector]),
  name: 'heistVanesOwnHull',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._hullId = null;
    this._slowNoted = false;
    this._lifted = false;
    this._liftedAt = null;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('jobs13:vanesHull:claimSeat', () => this._settleSuccessor());
  },

  _settleSuccessor() {
    const state = this.state;
    if (!state || this._done || !this._lifted) return;
    const T = J13_VANES_HULL_TUNING;
    this._done = true;
    holdPlantOffer(this, 'vanesHull', false);
    state.world.vaneStance = 'successor';
    if (!state.player) state.player = {};
    if (!state.player.marks) state.player.marks = {};
    state.player.marks.vane = true;
    if (this.bus) {
      this.bus.emit(J13_VANES_HULL_SETTLED, { outcome: 'successor', t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: T.successorPayCr, reason: 'jobs13_vanes_hull', label: 'OFF THE LINE' });
      this.bus.emit('toast', { text: 'Vane steps back from the rail. Sker has a new hand on the Line.', kind: 'good', ttl: 4.4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_VANES_HULL_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    if (!this._spawned) {
      if (state.world.vaneStance === 'enemy' || state.world.vaneStance === 'successor') return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hull = this.helpers.spawnEntity({
        type: 'prop', mass: 920, radius: 26,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { heistVanesHull: true, tetherable: true, nonHostile: true, scanLabel: "VANE'S HULL" },
      });
      if (hull && hull.id != null) this._hullId = hull.id;
      return;
    }

    if (this._done) return;
    const hull = this._hullId != null && state.entities.get(this._hullId);
    if (!hull || hull.alive === false || !hull.pos) return;
    if (!hull.vel) hull.vel = { x: 0, z: 0 };

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(hull.id) && String(att.ownerId) === String(state.playerId));

    if (!this._lifted) {
      if (!latched) return;
      const pace = heavyHaulPace(state, T.wantsLineClass);
      if (pace < 1 && !this._slowNoted) {
        this._slowNoted = true;
        this.bus?.emit('toast', { text: 'It moves. Slowly.', kind: 'info', ttl: 3 });
      }
      // The hull comes off the hook.
      const dx = player.pos.x - hull.pos.x;
      const dz = player.pos.z - hull.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      hull.vel.x = (dx / d) * 20 * pace;
      hull.vel.z = (dz / d) * 20 * pace;
      hull.pos.x += hull.vel.x * dt;
      hull.pos.z += hull.vel.z * dt;
      if (dist(hull.pos, T.anchor) >= T.liftWu) {
        this._lifted = true;
        this._liftedAt = now;
        if (this.bus) {
          this.bus.emit('jobs13:vanesHull:lifted', { t: now });
          this.bus.emit('toast', { text: 'Vane watches from the gantry. Sixty seconds to decide what you are.', kind: 'warn', ttl: 4.4 });
        }
      }
      return;
    }

    holdPlantOffer(this, 'vanesHull', now - this._liftedAt < T.reckoningS, {
      sender: 'VANE', headline: "THAT'S MY HULL", deadlineAt: this._liftedAt + T.reckoningS,
      choices: [{ id: 'claimSeat', label: 'STAND YOUR GROUND' }, { id: 'run', label: 'RUN WITH IT', cancel: true }],
    });

    // The reckoning window: the hull follows the rope while you decide.
    if (latched) {
      const dx = player.pos.x - hull.pos.x;
      const dz = player.pos.z - hull.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const pace = heavyHaulPace(state, T.wantsLineClass);
      hull.vel.x = (dx / d) * 20 * pace;
      hull.vel.z = (dz / d) * 20 * pace;
    } else {
      hull.vel.x *= (1 - 0.4 * dt);
      hull.vel.z *= (1 - 0.4 * dt);
    }
    hull.pos.x += hull.vel.x * dt;
    hull.pos.z += hull.vel.z * dt;

    const elapsed = now - this._liftedAt;
    const clearOfHook = dist(hull.pos, T.anchor);

    // Run with it: clear of the yard, however long a thin line takes, and Sker never forgets.
    if (clearOfHook >= T.runClearWu) {
      this._done = true;
      holdPlantOffer(this, 'vanesHull', false);
      state.world.vaneStance = 'enemy';
      if (this.bus) {
        this.bus.emit('heat:add', { delta: 3, reason: 'vanes_hull_stolen' });
        this.bus.emit(J13_VANES_HULL_SETTLED, { outcome: 'enemy', t: now });
        this.bus.emit('economy:grantCredits', { amount: T.enemyPayCr, reason: 'jobs13_vanes_hull', label: 'OFF THE LINE' });
        this.bus.emit('toast', { text: "You took Vane's own hull off the Line. Sker won't forget.", kind: 'warn', ttl: 4.4 });
      }
      return;
    }

    // Still in the yard after the whole sixty: you stood your ground.
    if (elapsed >= T.reckoningS && clearOfHook <= T.holdGroundWu) {
      this._settleSuccessor();
    }
  },

  destroy() {
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) { try { if (typeof off === 'function') off(); } catch (_) {} }
    }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._hullId = null;
    this._slowNoted = false;
    this._lifted = false;
    this._liftedAt = null;
    this._done = false;
  },
};
