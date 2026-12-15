// PL-92 Clean — a full sim-hour of Adventure flight without a crime, and the patrols
// at the gate queue just wave you through. Enjoy it while it lasts.

export const PL92_WAVED_EVENT = 'plants:pl92:wavedPast';

export const PL92_TUNING = Object.freeze({
  plId: 'pl92',
  cleanSecondsNeeded: 3600,
  gateRangeWu: 320,
});

export const pl92Clean = {
  modes: ['flight'],
  name: 'plants92',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._lastHeat = null;
    this._waved = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const reset = () => {
      const state = this.state;
      if (!state) return;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl92CleanSeconds = 0;
      this._waved = false;
    };
    for (const event of ['crime:recorded', 'law:offense']) {
      const off = this.bus.on(event, reset);
      if (typeof off === 'function') this._unsubs.push(off);
    }
    // Heat can rise with no recorded crime behind it (a customs-weir bolt, scan suspicion), so
    // any rise restarts the hour. The heat system names the pair value / previousValue.
    const offHeat = this.bus.on('heat:changed', (p) => {
      const state = this.state;
      if (!state || !p) return;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      if (typeof p.value === 'number' && typeof p.previousValue === 'number' && p.value > p.previousValue) {
        world.pl92CleanSeconds = 0;
        this._waved = false;
      }
    });
    if (typeof offHeat === 'function') this._unsubs.push(offHeat);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    world.pl92CleanSeconds = (world.pl92CleanSeconds || 0) + dt;

    if (this._waved || world.pl92CleanSeconds < PL92_TUNING.cleanSecondsNeeded) return;
    // Near a gate or its queue, the patrols wave you straight past.
    const list = state.entityList || [];
    for (const e of list) {
      if (!e || e.alive === false || !e.pos || !e.data) continue;
      if (!(e.data.gate === true || e.data.gateQueue === true || e.type === 'gate')) continue;
      if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) > PL92_TUNING.gateRangeWu) continue;
      this._waved = true;
      world.pl92CleanPass = true;
      if (this.bus) {
        this.bus.emit(PL92_WAVED_EVENT, { cleanSeconds: world.pl92CleanSeconds });
        this.bus.emit('toast', { text: 'Clean hour — patrols wave you straight past the gate queue.', kind: 'good', ttl: 4.2 });
      }
      return;
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._lastHeat = null;
    this._waved = false;
  },
};
