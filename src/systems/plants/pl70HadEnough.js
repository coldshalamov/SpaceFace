// PL-70 Had enough — the last small hull standing, wounded, decides the round is not worth it
// and bolts for the gate. Let it go and it remembers you. It comes back on a later boss wave
// wearing a scarf.
// Invariants: deterministic names off state.rng/wave index; escape removes the body through the
// ordinary retirement seam so wave-clear accounting never sticks; the survivor ledger lives on
// state.run.telemetry.pl70ScarfSurvivor.

import { hash32 } from '../../core/rng.js';
import { entityIndexFresh, queryLane } from '../../core/entityQuery.js';
import { activeFoundryHall, isFoundryHallRun, swarmArenaCenter } from '../foundryHallRuntime.js';

export const PL70_ESCAPED_EVENT = 'plants:pl70:escaped';
export const PL70_RETURNED_EVENT = 'plants:pl70:returned';

export const PL70_TUNING = Object.freeze({
  plId: 'pl70',
  smallHullMaxMass: 45,
  woundedHullFraction: 0.45,
  fleeSpeedWuS: 95,
  gateReachWu: 40,
  steerRate: 3.2,
});

const shipScratch = [];

const SCARF_NAMES = Object.freeze(['Patch', 'Soot', 'Tins', 'Brim', 'Rivet']);

function scarfNameFor(state, wave) {
  const seed = state.meta && Number.isFinite(state.meta.seed) ? state.meta.seed : 0;
  const h = hash32(seed, 'pl70-scarf', wave >>> 0) >>> 0;
  return SCARF_NAMES[h % SCARF_NAMES.length];
}

function smallWoundedHostile(e, now) {
  if (!e || e.type !== 'ship' || e.team !== 2 || e.alive === false) return false;
  const mass = Number(e.mass || (e.physicsBody && e.physicsBody.mass)) || 0;
  if (mass > PL70_TUNING.smallHullMaxMass) return false;
  const hullMax = Number(e.hullMax) || 0;
  const hull = Number(e.hull) || 0;
  if (!(hullMax > 0)) return false;
  return hull <= hullMax * PL70_TUNING.woundedHullFraction;
}

export const pl70HadEnough = {
  modes: ['swarm'],
  name: 'plants70',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._returnedForWave = new Set();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const offRunStarted = this.bus.on('run:started', () => this._returnedForWave.clear());
    if (typeof offRunStarted === 'function') this._unsubs.push(offRunStarted);
  },

  update(dt, state) {
    if (!state || !state.run || state.run.kind !== 'survival') return;
    if (state.run.phase !== 'active') return;
    const hall = activeFoundryHall(state);
    if (!hall && isFoundryHallRun(state)) return;
    const anchor = swarmArenaCenter(state);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const wave = Number(state.run.wave) || 0;
    // Only uniqueness matters. Stop at the second candidate and keep the
    // result from before the boss-wave callback, which can change the fleet.
    const ships = (entityIndexFresh(state) && state.entityIndex.ships) || queryLane(state, 'ships', shipScratch);
    let last = null;
    for (const e of ships) {
      if (!e || e.alive === false || e.type !== 'ship' || e.team !== 2 || e.data?.pl70Scarf === true) continue;
      if (last) { last = null; break; }
      last = e;
    }
    shipScratch.length = 0;

    // ── The return: boss wave after an escape, the scarf comes back with the wave. ──
    const telemetry = state.run.telemetry;
    const survivor = telemetry?.pl70ScarfSurvivor;
    if (survivor && wave > Number(survivor.escapedWave || 0) && wave % 5 === 0
      && !this._returnedForWave.has(wave) && typeof this.helpers?.spawnEntity === 'function') {
      this._returnedForWave.add(wave);
      const returned = this.helpers.spawnEntity({
        type: 'ship', team: 2, mass: 30, radius: 7,
        pos: { x: anchor.x, z: anchor.z - 400 }, vel: { x: 0, z: 40 },
        hull: 60, hullMax: 60,
        data: {
          pl70Scarf: true, displayName: survivor.name, scanLabel: `${String(survivor.name).toUpperCase()} (SCARF)`,
          ai: { forcePlayerTarget: true },
        },
      });
      if (returned && returned.id != null && this.bus) {
        this.bus.emit(PL70_RETURNED_EVENT, { entityId: returned.id, name: survivor.name, wave, t: now });
        this.bus.emit('toast', { text: `${survivor.name} is back. Wearing a scarf.`, kind: 'info', ttl: 3.2 });
      }
    }

    // ── The break-off: exactly one living hostile, small and wounded — it runs. ──
    if (!last) return;
    if (!last.data) last.data = {};
    const alreadyFleeing = last.data.pl70Fleeing === true;
    if (!alreadyFleeing && !smallWoundedHostile(last, now)) return;
    const gate = { x: anchor.x, z: anchor.z - 430 };
    if (!alreadyFleeing) {
      last.data.pl70Fleeing = true;
    }
    // Steer toward the gate — bounded, deterministic, no wall clock.
    if (last.pos && last.vel) {
      const dx = gate.x - last.pos.x;
      const dz = gate.z - last.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const speed = Math.hypot(last.vel.x, last.vel.z) || 1;
      const wantX = (dx / len) * PL70_TUNING.fleeSpeedWuS;
      const wantZ = (dz / len) * PL70_TUNING.fleeSpeedWuS;
      const blend = Math.min(1, PL70_TUNING.steerRate * dt);
      last.vel.x += (wantX - last.vel.x) * blend;
      last.vel.z += (wantZ - last.vel.z) * blend;
      if (len <= PL70_TUNING.gateReachWu) {
        // Out the gate: retire through the ordinary seam so the wave can complete.
        last.alive = false;
        const name = scarfNameFor(state, wave);
        if (telemetry && Object.getPrototypeOf(telemetry) === Object.prototype) {
          telemetry.pl70ScarfSurvivor = { name, scarf: true, escapedWave: wave };
        }
        if (this.bus) {
          this.bus.emit('entity:retired', { id: last.id, cause: 'plants:pl70:escaped', t: now });
          this.bus.emit(PL70_ESCAPED_EVENT, { entityId: last.id, name, wave, t: now });
          this.bus.emit('toast', { text: `${name} has had enough. It is leaving.`, kind: 'info', ttl: 3.0 });
        }
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    if (this._returnedForWave) this._returnedForWave.clear();
  },
};
