// PL-99 Back in 5 — a berth window at Helios, off every lane, with a sign in it.
// All game it reads Back in 5. After any ending, it reads Gone fishing.

export const PL99_SEEN_EVENT = 'plants:pl99:seenBackIn5';
export const PL99_FISHING_EVENT = 'plants:pl99:goneFishing';

export const PL99_TUNING = Object.freeze({
  plId: 'pl99',
  anchor: { x: -1620, z: -980 },
  sector: 'sector_helios_prime',
  activationRadiusWu: 520,
  signRangeWu: 200,
});

function hasAnyEnding(state) {
  if (state.story && state.story.endingId) return true;
  if (state.world && state.world.endingCompleted) return true;
  if (state.postEndingReplay && state.postEndingReplay.completed) return true;
  return false;
}

export const pl99BackInFive = {
  modes: ['flight'],
  sectors: Object.freeze([PL99_TUNING.sector]),
  name: 'plants99',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._signId = null;
    this._seen = false;
    this._fished = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL99_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL99_TUNING;

    if (!this._spawned) {
      // Lazy-spawn ONLY within the small radius — far off the 47-A corridor.
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const sign = this.helpers.spawnEntity({
        type: 'prop', mass: 30, radius: 8, collides: false,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { pl99Sign: true, nonHostile: true, scanLabel: 'Back in 5' },
      });
      if (sign && sign.id != null) this._signId = sign.id;
      return;
    }

    const sign = this._signId != null && state.entities.get(this._signId);
    if (!sign || !sign.data) return;
    if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.signRangeWu) return;

    if (hasAnyEnding(state)) {
      if (!this._fished) {
        this._fished = true;
        sign.data.scanLabel = 'Gone fishing';
        if (this.bus) {
          this.bus.emit(PL99_FISHING_EVENT, { t: now });
          this.bus.emit('toast', { text: 'The berth sign no longer says Back in 5. It reads: Gone fishing.', kind: 'info', ttl: 5 });
        }
      }
    } else if (!this._seen) {
      this._seen = true;
      if (this.bus) this.bus.emit(PL99_SEEN_EVENT, { t: now });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._signId = null;
    this._seen = false;
    this._fished = false;
  },
};
