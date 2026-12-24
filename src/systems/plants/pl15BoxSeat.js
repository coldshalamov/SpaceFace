import { eventOnly } from '../plantSupport.js';

// PL-15 Box seat — the Foundry rim has a high window with the best view in the house.
// Put a thrown enemy through it and Kiln bills you for the glass.
// Invariants: deterministic (state.simTime); event-driven; session state on `this`.

import { kilnSilentFor } from '../../data/swarmJuice.js';
import { activeFoundryHall, isFoundryHallRun, swarmArenaCenter } from '../foundryHallRuntime.js';

export const PL15_BOX_SEAT_EVENT = 'plants:pl15:boxSeat';

export const PL15_TUNING = Object.freeze({
  plId: 'pl15',
  arenaId: 'helios_core',
  // The box-seat window: a high rim patch in arena-local coordinates.
  center: { x: 0, z: -340 },
  radiusWu: 90,
  impactMinWuS: 4,
  memoryCap: 8,
});

export function inBoxSeatZone(pos, center = PL15_TUNING.center, radiusWu = PL15_TUNING.radiusWu) {
  if (!pos) return false;
  return Math.hypot(pos.x - center.x, pos.z - center.z) <= radiusWu;
}

/** Canonical player-throw attribution shared by the box seat and the gong. */
export function isPlayerThrown(data, payload, playerId, now) {
  const d = data || {};
  if ((d.thrownByPlayerUntil || 0) >= now) return true;
  if (d.thrownBy === playerId || d.thrownBy === 'player') return true;
  if (d.lastThrowerId === playerId) return true;
  if ((d.energisedUntil || 0) >= now && d.energisedBy === playerId) return true;
  if (payload && payload.thrownBy === playerId) return true;
  return false;
}

export const pl15BoxSeat = {
  modes: ['swarm'],
  name: 'plants15',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._unsubs = [];
    this._hits = 0;
    this._perVictim = new Map();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => { this._hits = 0; this._perVictim.clear(); });
  },

  update: eventOnly,

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._perVictim = new Map();
    this.state = null;
    this.bus = null;
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const run = s.run;
    if (!run || run.arenaId !== PL15_TUNING.arenaId) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    const thrownId = p.thrownBy === s.playerId ? (p.thrownId != null ? p.thrownId : null) : null;
    // The honest read: a player-thrown enemy body arrives in the zone — either flagged on the
    // impact or carrying a throw stamp the tether release left on its data.
    const now0 = Number.isFinite(s.simTime) ? s.simTime : 0;
    const hall = activeFoundryHall(s);
    if (!hall && isFoundryHallRun(s)) return;
    const anchor = swarmArenaCenter(s);
    const center = { x: anchor.x + PL15_TUNING.center.x, z: anchor.z + PL15_TUNING.center.z };
    let victim = null;
    for (const id of [aId, bId]) {
      if (id == null || id === s.playerId) continue;
      const e = s.entities && s.entities.get(id);
      if (!e || e.type !== 'ship' || !e.pos) continue;
      if ((thrownId === id || isPlayerThrown(e.data, p, s.playerId, now0))
        && inBoxSeatZone(e.pos, center)) { victim = e; break; }
    }
    if (!victim) return;
    const closing = Number(p.preSolveClosingSpeed ?? p.closingSpeed ?? p.speed) || 0;
    if (closing < PL15_TUNING.impactMinWuS) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    if (this._perVictim.size >= PL15_TUNING.memoryCap) this._perVictim.delete(this._perVictim.keys().next().value);
    if ((this._perVictim.get(victim.id) || -Infinity) > now - 3) return;
    this._perVictim.set(victim.id, now);
    this._hits += 1;
    const line = this._hits === 1 ? 'Mind the glass.' : "That's coming out of your deposit.";
    this.bus.emit(PL15_BOX_SEAT_EVENT, { victimId: victim.id, hits: this._hits, line, t: now });
    if (!kilnSilentFor(s, s.run?.wave)) this.bus.emit('comms:popup', {
      id: `plants:pl15:kiln:${this._hits}`, sender: 'KILN', category: 'traffic',
      text: line, ttl: 5, persist: false,
    });
    this.bus.emit('audio:cue', { id: 'warning', position: victim.pos, gain: 0.7, rate: 1.1 });
  },
};
