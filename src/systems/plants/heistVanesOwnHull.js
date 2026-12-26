// 13_JOBS_AND_HEISTS.md — Sker, Heist: Off the Line (wants Line Class VI).
// Boss Vane's own hull hangs on the last hook with Vane watching from the gantry. Any line
// lifts it, a Class VI at full pace; then sixty seconds decide what you are: run with it and be
// his enemy, or stand your ground and be his successor.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat, no job required.

import { roadsideJob, drift, playerAttached } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { heavyHaulPace } from '../../data/lineProgression.js';
import { holdPlantOffer } from './plantOffer.js';
import { distXZDefaulted } from '../../core/math.js';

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

const T = J13_VANES_HULL_TUNING;

export const heistVanesOwnHull = roadsideJob({
  name: 'heistVanesOwnHull', site: T,
  settled: world => world.vaneStance === 'enemy' || world.vaneStance === 'successor',
  reset() {
    this._hullId = null;
    this._slowNoted = false;
    this._lifted = false;
    this._liftedAt = null;
  },
  bind(on) {
    on('jobs13:vanesHull:claimSeat', () => this._settleSuccessor());
  },
  _settleSuccessor() {
    const state = this.state;
    if (!state || this._done || !this._lifted) return;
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
  spawn() {
    const hull = this.helpers.spawnEntity({
      type: 'prop', mass: 920, radius: 26,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      data: { heistVanesHull: true, tetherable: true, nonHostile: true, scanLabel: "VANE'S HULL" },
    });
    if (hull && hull.id != null) this._hullId = hull.id;
  },
  step(dt, state, player, now) {
    const hull = this._hullId != null && state.entities.get(this._hullId);
    if (!hull || hull.alive === false || !hull.pos) return;
    if (!hull.vel) hull.vel = { x: 0, z: 0 };

    const latched = playerAttached(state, hull);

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
      drift(hull, dt);
      if (distXZDefaulted(hull.pos, T.anchor) >= T.liftWu) {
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
    drift(hull, dt);

    const elapsed = now - this._liftedAt;
    const clearOfHook = distXZDefaulted(hull.pos, T.anchor);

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
});
