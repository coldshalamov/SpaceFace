// PL-93 KILN 7 — a weathered wreck in the Foundry's Scrap Yard with that painted on it.
// Tow it to the Forge pad and Kiln says nothing at all for one whole round.

export const PL93_SILENCED_EVENT = 'plants:pl93:kilnSilenced';

export const PL93_TUNING = Object.freeze({
  plId: 'pl93',
  wreckOffset: { x: -280, z: 240 },
  forgeRangeWu: 110,
});

export const pl93KilnSeven = {
  modes: ['swarm'],
  name: 'plants93',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._wreckId = null;
    this._silenced = false;
  },

  update(dt, state) {
    if (!state || !state.run) return;
    if (state.run.kind !== 'survival') return;
    const T = PL93_TUNING;

    if (!this._spawned) {
      const anchor = state.run.arenaAnchor;
      if (!anchor || !Number.isFinite(anchor.x)) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const wreck = this.helpers.spawnEntity({
        type: 'wreck', mass: 120, radius: 16, collides: true,
        pos: { x: anchor.x + T.wreckOffset.x, z: anchor.z + T.wreckOffset.z },
        vel: { x: 0, z: 0 },
        data: { pl93KilnSeven: true, tetherable: true, nonHostile: true, scanLabel: 'KILN 7' },
      });
      if (wreck && wreck.id != null) this._wreckId = wreck.id;
      return;
    }

    if (this._silenced) return;
    const wreck = this._wreckId != null && state.entities && state.entities.get(this._wreckId);
    if (!wreck || wreck.alive === false || !wreck.pos) return;
    const forge = state.run.forgePos || state.run.arenaAnchor;
    if (!forge || !Number.isFinite(forge.x)) return;
    if (Math.hypot(wreck.pos.x - forge.x, wreck.pos.z - forge.z) <= T.forgeRangeWu) {
      this._silenced = true;
      state.run.kilnSilentUntilWave = (state.run.wave || 1) + 1;
      wreck.data.deliveredToForge = true;
      if (this.bus) {
        this.bus.emit(PL93_SILENCED_EVENT, { untilWave: state.run.kilnSilentUntilWave });
        this.bus.emit('toast', { text: 'KILN 7 reaches the Forge. Kiln goes completely quiet for a round.', kind: 'info', ttl: 4.5 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._wreckId = null;
    this._silenced = false;
  },
};
