// PL-91 A price on you — enough chaos and a named hunter takes the contract.
// Static gives the arrival time. Be ready, be elsewhere, or be waiting with something heavy.

import { hash32 } from '../../core/rng.js';

export const PL91_ANNOUNCED_EVENT = 'plants:pl91:contractAnnounced';
export const PL91_ARRIVED_EVENT = 'plants:pl91:hunterArrived';

export const PL91_TUNING = Object.freeze({
  plId: 'pl91',
  heatNeeded: 4,
  crimesNeeded: 5,
  guardS: 30,
  arrivalDelayS: 45,
  spawnDistanceWu: 620,
  hunterNames: ['Vex Harrow', 'Sable Korr', 'Grit Vance'],
});

export const pl91PriceOnYou = {
  modes: ['flight'],
  name: 'plants91',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._announced = false;
    this._arrived = false;
    this._arrivalAt = -1;
    this._hunterName = null;
    this._hunterId = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const countCrime = () => {
      const state = this.state;
      if (!state) return;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl91CrimeCount = (world.pl91CrimeCount | 0) + 1;
    };
    for (const event of ['crime:recorded', 'law:offense']) {
      const off = this.bus.on(event, countCrime);
      if (typeof off === 'function') this._unsubs.push(off);
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (now < PL91_TUNING.guardS) return; // 47-A replay guard
    const world = state.world || {};
    const T = PL91_TUNING;

    if (!this._announced) {
      const heat = world.heat | 0;
      const crimes = world.pl91CrimeCount | 0;
      if (heat < T.heatNeeded && crimes < T.crimesNeeded) return;
      this._announced = true;
      const seed = state.meta && state.meta.seed;
      const h = hash32(seed || 0, 'pl91-hunter') >>> 0;
      this._hunterName = T.hunterNames[h % T.hunterNames.length];
      this._arrivalAt = now + T.arrivalDelayS;
      if (this.bus) {
        this.bus.emit(PL91_ANNOUNCED_EVENT, { hunter: this._hunterName, arrivalAt: this._arrivalAt, t: now });
        this.bus.emit('toast', { text: `Static: '${this._hunterName} took your contract. Arrival in 45 seconds.'`, kind: 'warn', ttl: 5 });
      }
      return;
    }

    if (!this._arrived && now >= this._arrivalAt) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._arrived = true;
      const hunter = this.helpers.spawnEntity({
        type: 'ship', team: 2, mass: 85, radius: 11, collides: true,
        pos: { x: player.pos.x + T.spawnDistanceWu, z: player.pos.z + T.spawnDistanceWu * 0.3 },
        vel: { x: 0, z: 0 },
        data: { pl91Hunter: true, scanLabel: this._hunterName.toUpperCase(), bountyHunter: true },
      });
      if (hunter && hunter.id != null) this._hunterId = hunter.id;
      if (this.bus) {
        this.bus.emit(PL91_ARRIVED_EVENT, { hunter: this._hunterName, t: now });
        this.bus.emit('toast', { text: `${this._hunterName} is here. The contract is open.`, kind: 'warn', ttl: 4.5 });
      }
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._announced = false;
    this._arrived = false;
    this._arrivalAt = -1;
    this._hunterName = null;
    this._hunterId = null;
  },
};
