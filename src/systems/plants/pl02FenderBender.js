// PL-02 Fender-bender — bump a parked civilian near a station and the owner wakes up angry.
// Leave inside 10 s without stopping and the dock has your description.
// Invariants: deterministic (state.simTime only); bounded session state on `this`;
// single-writer via bus events — never writes heat/law state directly.

export const PL02_ALARM_EVENT = 'plants:pl02:alarm';
export const PL02_DESCRIBED_EVENT = 'plants:pl02:described';

export const PL02_TUNING = Object.freeze({
  plId: 'pl02',
  closingMinWuS: 4,
  stationRangeWu: 1200,
  fleeWindowS: 10,
  stopSpeedWuS: 6,
  fleeDistanceWu: 600,
  memoryCap: 8,
});

export const pl02FenderBender = {
  modes: ['flight'],
  name: 'plants02',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._bumps = new Map(); // victimId -> { simTime, x, z }
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('game:newGame', () => this._bumps.clear());
  },

  update(dt, state) {
    if (!this.bus || this._bumps.size === 0) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const speed = Math.hypot(player.vel?.x || 0, player.vel?.z || 0);
    for (const [victimId, bump] of [...this._bumps]) {
      if (now - bump.simTime > PL02_TUNING.fleeWindowS) { this._bumps.delete(victimId); continue; }
      if (speed < PL02_TUNING.stopSpeedWuS) { this._bumps.delete(victimId); continue; } // stopped: owned it
      const dist = Math.hypot(player.pos.x - bump.x, player.pos.z - bump.z);
      if (dist > PL02_TUNING.fleeDistanceWu) {
        this._bumps.delete(victimId);
        this.bus.emit(PL02_DESCRIBED_EVENT, { victimId, t: now });
        this.bus.emit('comms:popup', {
          id: `plants:pl02:described:${victimId}`, sender: 'DOCK CONTROL', category: 'traffic',
          text: 'Hit a parked hull and ran. The dock has your description.', ttl: 6, persist: false,
        });
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._bumps = new Map();
    this.state = null;
    this.bus = null;
  },

  _nearStation(pos, state) {
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (e && e.type === 'station' && e.alive !== false && e.pos
        && Math.hypot(pos.x - e.pos.x, pos.z - e.pos.z) <= PL02_TUNING.stationRangeWu) return true;
    }
    return false;
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    if (s.mode && s.mode !== 'flight') return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    if (aId !== s.playerId && bId !== s.playerId) return;
    const victimId = aId === s.playerId ? bId : aId;
    const victim = s.entities && s.entities.get(victimId);
    if (!victim || victim.alive === false || victim.type !== 'ship') return;
    if (victim.team === 1) return;
    const victimSpeed = Math.hypot(victim.vel?.x || 0, victim.vel?.z || 0);
    if (victimSpeed > 2) return; // not parked
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL02_TUNING.closingMinWuS) return;
    if (!victim.pos || !this._nearStation(victim.pos, s)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    if (this._bumps.size >= PL02_TUNING.memoryCap) this._bumps.delete(this._bumps.keys().next().value);
    this._bumps.set(victimId, { simTime: now, x: victim.pos.x, z: victim.pos.z });
    this.bus.emit(PL02_ALARM_EVENT, { victimId, closing, t: now });
    this.bus.emit('comms:popup', {
      id: `plants:pl02:hail:${victimId}:${Math.floor(now)}`, sender: 'PARKED SKIFF', category: 'traffic',
      text: 'Watch the paint!', ttl: 5, persist: false,
    });
    this.bus.emit('audio:cue', { id: 'warning', position: victim.pos, gain: 0.6, rate: 1.2 });
  },
};
