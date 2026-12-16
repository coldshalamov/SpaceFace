// PL-69 Kiln's tip — round seven, a gold Wasp crosses the floor without firing. Catch it on
// the Line and the Forge owes you a free slot. Shoot it and you get nothing but the noise.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// the free token rides run.telemetry.freeForgeCharges — written here as the plant's owned row, never credits.

import { kilnSilentFor } from '../../data/swarmJuice.js';
import { hash32 } from '../../core/rng.js';
import { swarmArenaCenter } from '../foundryHallRuntime.js';

export const PL69_CAUGHT_EVENT = 'plants:pl69:tipCaught';
export const PL69_WASTED_EVENT = 'plants:pl69:tipWasted';

export const PL69_TUNING = Object.freeze({
  plId: 'pl69',
  tipWave: 7,
  waspMass: 16,
  waspRadius: 9,
  crossSpeedWuS: 55,
  traverseWu: 800,
});

export function goldWaspLane(seed, arenaId) {
  const h = hash32(seed || 0, arenaId || '', 'pl69-goldwasp') >>> 0;
  return { z: (h % 240) - 120, dir: (h % 2) === 0 ? 1 : -1 };
}

export const pl69KilnsTip = {
  modes: ['swarm'],
  name: 'plants69',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._waspId = null;
    this._settled = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('tether:latched', (p) => this._onLatched(p));
    on('entity:killed', (p) => this._onKilled(p));
    on('run:ended', () => { this._waspId = null; this._settled = false; });
  },

  update(dt, state) {
    if (!state || !state.run) return;
    if (state.run.phase !== 'active' || state.run.wave !== PL69_TUNING.tipWave) return;
    let wasp = this._waspId != null && state.entities ? state.entities.get(this._waspId) : null;
    if ((!wasp || wasp.alive === false) && !this._settled && typeof this.helpers?.spawnEntity === 'function') {
      const lane = goldWaspLane(state.meta && state.meta.seed, state.run.arenaId);
      const center = swarmArenaCenter(state);
      wasp = this.helpers.spawnEntity({
        type: 'ship', mass: PL69_TUNING.waspMass, radius: PL69_TUNING.waspRadius,
        hull: 60, hullMax: 60, team: 0,
        pos: { x: center.x - lane.dir * PL69_TUNING.traverseWu / 2, z: center.z + lane.z },
        vel: { x: lane.dir * PL69_TUNING.crossSpeedWuS, z: 0 },
        data: { goldTipWasp: true, name: 'Gold Wasp', nonHostile: true, neverFires: true },
      });
      this._waspId = wasp ? wasp.id : null;
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._waspId = null;
    this._settled = false;
  },

  _onLatched(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const waspId = this._waspId;
    if (waspId == null || this._settled) return;
    const targetId = p.targetId != null ? p.targetId : p.target;
    if (targetId !== waspId) return;
    const latcher = p.sourceId ?? p.entityId ?? p.latcherId;
    if (latcher != null && latcher !== s.playerId) return;
    this._settled = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const telemetry = s.run?.telemetry;
    const freeForgeCharges = (telemetry?.freeForgeCharges || 0) + 1;
    if (telemetry && Object.getPrototypeOf(telemetry) === Object.prototype) telemetry.freeForgeCharges = freeForgeCharges;
    this.bus.emit(PL69_CAUGHT_EVENT, { waspId, freeForgeCharges, t: now });
    if (!kilnSilentFor(s, s.run?.wave)) this.bus.emit('comms:popup', {
      id: 'plants:pl69:caught', sender: 'KILN', category: 'traffic',
      text: 'Caught the tip. The Forge owes you one.', ttl: 5, persist: false,
    });
    this.bus.emit('audio:cue', { id: 'confirm', position: null, gain: 0.8, rate: 1.2 });
  },

  _onKilled(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const waspId = this._waspId;
    if (waspId == null || this._settled) return;
    const id = p.id != null ? p.id : p.victimId;
    if (id !== waspId) return;
    this._settled = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this.bus.emit(PL69_WASTED_EVENT, { waspId, t: now });
    if (!kilnSilentFor(s, s.run?.wave)) this.bus.emit('comms:popup', {
      id: 'plants:pl69:wasted', sender: 'KILN', category: 'traffic',
      text: 'That was a tip, not a target.', ttl: 5, persist: false,
    });
  },
};
