// PL-96 Something big — once in a long while something enormous and slow passes far
// beneath Triton. Be there quiet, lamps off, and it passes close beneath your keel.

export const PL96_CLOSE_EVENT = 'plants:pl96:passedClose';

export const PL96_TUNING = Object.freeze({
  plId: 'pl96',
  sector: 'sector_triton_wake',
  quietSpeedWuS: 16,
  closeRangeWu: 600,
  passCloseWu: 120,
  windowPeriodS: 300,
  driftSpeedWuS: 14,
});

export const pl96SomethingBig = {
  modes: ['flight'],
  sectors: Object.freeze([PL96_TUNING.sector]),
  name: 'plants96',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawnedWindow = -1;
    this._leviathanId = null;
    this._passedClose = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL96_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL96_TUNING;

    const forced = !!(state.world && state.world.pl96ForceWindow === true);
    const windowIndex = Math.floor(now / T.windowPeriodS);
    const inWindow = forced || windowIndex % 3 === 1;

    if (inWindow && this._spawnedWindow !== windowIndex) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawnedWindow = windowIndex;
      const spawn = this.helpers.spawnEntity({
        type: 'prop', mass: 9000, radius: 160, collides: false,
        pos: { x: player.pos.x - 800, z: player.pos.z + 500 },
        vel: { x: T.driftSpeedWuS, z: 0 },
        data: { pl96Leviathan: true, deepPlane: true, nonHostile: true, scanLabel: 'UNKNOWN MASS' },
      });
      if (spawn && spawn.id != null) this._leviathanId = spawn.id;
      return;
    }

    if (this._passedClose) return;
    const leviathan = this._leviathanId != null && state.entities.get(this._leviathanId);
    if (!leviathan || leviathan.alive === false || !leviathan.pos) return;
    // It glides on, slow and enormous, far beneath everything.
    if (leviathan.vel) {
      leviathan.pos.x += leviathan.vel.x * dt;
      leviathan.pos.z += leviathan.vel.z * dt;
    }

    const speed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const lampsOff = (player.data && (player.data.lampsOff === true || player.data.cloaked === true))
      || speed <= T.quietSpeedWuS;
    if (!lampsOff) return;
    const dist = Math.hypot(leviathan.pos.x - player.pos.x, leviathan.pos.z - player.pos.z);
    if (dist > T.closeRangeWu) return;
    this._passedClose = true;
    leviathan.data.passedCloseBeneath = true;
    if (this.bus) {
      this.bus.emit(PL96_CLOSE_EVENT, { t: now, dist });
      this.bus.emit('vfx:burst', { kind: 'deep_shadow', x: player.pos.x, z: player.pos.z });
      this.bus.emit('audio:sfx', { name: 'deep_hum' });
      this.bus.emit('toast', { text: 'Something enormous glides right beneath your keel.', kind: 'info', ttl: 5 });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawnedWindow = -1;
    this._leviathanId = null;
    this._passedClose = false;
  },
};
