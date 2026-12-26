import * as lifecycle from '../plantLifecycle.js';
import { eventOnly } from '../plantSupport.js';

// PL-08 Applause — a player-attributed thrown kill near a station flashes the dock lamps twice.
// Invariants: deterministic (state.simTime only); event-driven; single-writer via bus events.

export const PL08_APPLAUSE_EVENT = 'plants:pl08:applause';

export const PL08_TUNING = Object.freeze({
  plId: 'pl08',
  stationRangeWu: 1200,
  cooldownS: 6,
});

export const pl08Applause = {
  modes: ['flight'],
  name: 'plants08',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._unsubs = [];
    this._lastAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('entity:killed', (p) => this._onKilled(p));
  },

  update: eventOnly,

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
  },

  _stationNear(pos, state) {
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (e && e.type === 'station' && e.alive !== false && e.pos
        && Math.hypot(pos.x - e.pos.x, pos.z - e.pos.z) <= PL08_TUNING.stationRangeWu) return e;
    }
    return null;
  },

  _onKilled(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    if (s.mode && s.mode !== 'flight') return;
    if (p.killerId !== s.playerId && p.attributorId !== s.playerId && p.ownerId !== s.playerId) return;
    const cause = `${p.cause || ''} ${p.presentation?.cause || ''}`;
    if (!/throw|slingshot|impact|collision|massline/.test(cause)) return;
    const victim = s.entities && s.entities.get(p.id != null ? p.id : p.victimId);
    const pos = (victim && victim.pos) || p.pos;
    if (!pos) return;
    const station = this._stationNear(pos, s);
    if (!station) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    // A new or loaded game winds the clock back; an old clap must not hold the room silent.
    if (now >= this._lastAt && now - this._lastAt < PL08_TUNING.cooldownS) return;
    this._lastAt = now;
    this.bus.emit(PL08_APPLAUSE_EVENT, { stationId: station.data?.stationId || null, flashes: 2, t: now });
    this.bus.emit('station:sideEvent', { kind: 'applause_flash', stationId: station.data?.stationId || null, flashes: 2, t: now });
    this.bus.emit('audio:cue', { id: 'confirm', position: pos, gain: 0.7, rate: 1.15 });
  },
};
