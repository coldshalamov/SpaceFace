// PL-67 The Gong — a hanging steel plate in the Foundry. Ring it with a thrown body and every
// enemy in earshot staggers.
// Invariants: deterministic (state.simTime); spawn through helpers.spawnEntity; stun stamps
// read by the existing status path; damp impulses through queuePhysicsImpulse.

import { activeFoundryHall, isFoundryHallRun } from '../foundryHallRuntime.js';

export const PL67_RING_EVENT = 'plants:pl67:gongRing';

export const PL67_TUNING = Object.freeze({
  plId: 'pl67',
  arenaId: 'helios_core',
  impactMinWuS: 14,
  stunRadiusWu: 240,
  stunSecondsS: 1.0,
  dampImpulse: 140,
  cooldownS: 8,
  gongPos: { x: 0, z: -240 },
});

/** Canonical player-throw attribution shared with the box seat. */
export function isPlayerThrown(data, payload, playerId, now) {
  const d = data || {};
  if ((d.thrownByPlayerUntil || 0) >= now) return true;
  if (d.thrownBy === playerId || d.thrownBy === 'player') return true;
  if (d.lastThrowerId === playerId) return true;
  if ((d.energisedUntil || 0) >= now && d.energisedBy === playerId) return true;
  if (payload && payload.thrownBy === playerId) return true;
  return false;
}

export const pl67TheGong = {
  modes: ['swarm'],
  name: 'plants67',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._gongId = null;
    this._lastRingAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => { this._gongId = null; });
  },

  update(dt, state) {
    if (!state || !state.run) return;
    if (state.run.arenaId !== PL67_TUNING.arenaId) return;
    if (state.run.phase === 'ended' || state.run.phase === 'victory') return;
    let gong = this._gongId != null && state.entities ? state.entities.get(this._gongId) : null;
    if ((!gong || gong.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      const hall = activeFoundryHall(state);
      if (!hall && isFoundryHallRun(state)) return;
      const anchor = hall?.at ?? { x: 0, z: 0 };
      gong = this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 18, collides: true, immortal: true,
        pos: { x: anchor.x + PL67_TUNING.gongPos.x, z: anchor.z + PL67_TUNING.gongPos.z }, vel: { x: 0, z: 0 },
        data: { isTheGong: true, name: 'Hanging Gong', landmark: true },
      });
      this._gongId = gong ? gong.id : null;
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._gongId = null;
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    if (!s.run || s.run.arenaId !== PL67_TUNING.arenaId) return;
    const gongId = this._gongId;
    if (gongId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId !== gongId && bId !== gongId) return;
    const strikerId = aId === gongId ? bId : aId;
    if (strikerId == null || strikerId === s.playerId) return;
    const striker = s.entities && s.entities.get(strikerId);
    if (!striker || !striker.data) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    // Only a player-thrown body rings it: any canonical throw stamp the rope leaves behind.
    if (!isPlayerThrown(striker.data, p, s.playerId, now)) return;
    const closing = Number(p.preSolveClosingSpeed ?? p.closingSpeed ?? p.speed) || 0;
    if (closing < PL67_TUNING.impactMinWuS) return;
    if (now - this._lastRingAt < PL67_TUNING.cooldownS) return;
    this._lastRingAt = now;
    const gong = s.entities && s.entities.get(gongId);
    if (!gong?.pos) return;
    const center = gong.pos;
    let stunned = 0;
    const physics = s.physics;
    const list = Array.isArray(s.entityList) ? s.entityList : [];
    for (const e of list) {
      if (!e || e.alive === false || e.type !== 'ship' || e.team === 1 || !e.pos) continue;
      const dist = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
      if (dist > PL67_TUNING.stunRadiusWu) continue;
      e.data = e.data || {};
      e.data.stunUntil = now + PL67_TUNING.stunSecondsS;
      stunned += 1;
      if (physics && typeof physics.queuePhysicsImpulse === 'function' && e.vel) {
        physics.queuePhysicsImpulse(e.id, {
          x: -(e.vel.x || 0) * (e.mass || 20) * 0.5,
          z: -(e.vel.z || 0) * (e.mass || 20) * 0.5,
        }, { source: 'plants:pl67:gongDamp' });
      }
    }
    this.bus.emit(PL67_RING_EVENT, { strikerId, stunned, t: now });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: center, gain: 0.7, rate: 0.5 });
  },
};
