// PL-64 The heckler — a spectator drone on the arena rail with opinions. Put a body through
// it and it goes quiet; next round it is back on the rail, taped up.
// Invariants: anchored to the Foundry hall; canonical throw attribution shared with the
// box seat and the gong; the taped-up return lives on run.telemetry.pl64TapedUp.

import { activeFoundryHall, isFoundryHallRun, swarmArenaCenter } from '../foundryHallRuntime.js';

export const PL64_SILENCED_EVENT = 'plants:pl64:silenced';

export const PL64_TUNING = Object.freeze({
  plId: 'pl64',
  railOffset: { x: 240, z: -330 },
  droneRadius: 5,
  droneMass: 4,
  knockoutMinClosingWuS: 6,
});

function isPlayerThrown(data, payload, playerId, now) {
  const d = data || {};
  if ((d.thrownByPlayerUntil || 0) >= now) return true;
  if (d.thrownBy === playerId || d.thrownBy === 'player') return true;
  if (d.lastThrowerId === playerId) return true;
  if ((d.energisedUntil || 0) >= now && d.energisedBy === playerId) return true;
  if ((d.energisedUntil || 0) >= now) return true;
  if (payload && payload.thrownBy === playerId) return true;
  return false;
}

export const pl64TheHeckler = {
  modes: ['swarm'],
  name: 'plants64',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._droneId = null;
    this._wave = -1;
    this._knockedOutWave = null; // the wave it was silenced on: stays off the rail for that round
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => { this._droneId = null; this._knockedOutWave = null; });
    on('run:started', () => { this._knockedOutWave = null; });
  },

  update(dt, state) {
    if (!state || !state.run || state.run.kind !== 'survival') return;
    if (state.run.phase === 'ended' || state.run.phase === 'victory') return;
    const wave = Number(state.run.wave) || 0;
    // Silence lasts the round: no respawn, taped or otherwise, until the wave changes. The
    // taped-up return belongs to the next round.
    if (this._knockedOutWave !== null && wave === this._knockedOutWave) return;
    const droneGone = this._droneId == null
      || !state.entities || !state.entities.get(this._droneId)
      || state.entities.get(this._droneId).alive === false;
    if (!droneGone) {
      this._wave = wave;
      return;
    }
    const hall = activeFoundryHall(state);
    if (!hall && isFoundryHallRun(state)) return;
    const anchor = swarmArenaCenter(state);
    const tapedUp = state.run.telemetry?.pl64TapedUp === true;
    const returning = wave !== this._wave && tapedUp;
    this._wave = wave;
    if (this._droneId != null && !returning) return;
    if (typeof this.helpers?.spawnEntity !== 'function') return;
    const pos = { x: anchor.x + PL64_TUNING.railOffset.x, z: anchor.z + PL64_TUNING.railOffset.z };
    const drone = this.helpers.spawnEntity({
      type: 'prop', mass: PL64_TUNING.droneMass, radius: PL64_TUNING.droneRadius,
      pos, vel: { x: 0, z: 0 },
      data: {
        pl64Heckler: true, nonHostile: true, scanLabel: 'HECKLER DRONE',
        tapedUp,
      },
    });
    if (drone && drone.id != null) {
      this._droneId = drone.id;
      if (returning && this.bus) {
        this.bus.emit('toast', { text: 'Back on the rail. Taped up.', kind: 'info', ttl: 3.0 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    if (this._droneId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    if (aId !== this._droneId && bId !== this._droneId) return;
    const strikerId = aId === this._droneId ? bId : aId;
    if (strikerId === s.playerId) return; // the pilot shoving it personally is fine — it dodges
    const striker = s.entities && s.entities.get(strikerId);
    if (!striker) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const closing = Number(p.preSolveClosingSpeed ?? p.closingSpeed ?? p.speed) || 0;
    if (closing < PL64_TUNING.knockoutMinClosingWuS) return;
    // An enemy hull counts outright; anything else must be a player-thrown body.
    const enemyHull = striker.type === 'ship' && striker.team === 2;
    if (!enemyHull && !isPlayerThrown(striker.data, p, s.playerId, now)) return;
    const drone = s.entities.get(this._droneId);
    if (drone) {
      drone.alive = false;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('entity:retired', { id: drone.id, cause: 'plants:pl64:silenced', t: now });
      }
    }
    const telemetry = s.run?.telemetry;
    if (telemetry && Object.getPrototypeOf(telemetry) === Object.prototype) telemetry.pl64TapedUp = true;
    this.bus.emit(PL64_SILENCED_EVENT, { droneId: this._droneId, strikerId, t: now });
    this.bus.emit('vfx:burst', { kind: 'drone_pop', pos: drone && drone.pos ? { x: drone.pos.x, z: drone.pos.z } : null });
    this.bus.emit('audio:sfx', { id: 'heckler_pop' });
    this._droneId = null;
    this._knockedOutWave = Number(s.run?.wave) || 0;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._droneId = null;
    this._knockedOutWave = null;
  },
};
