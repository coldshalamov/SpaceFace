// PL-46 The wreck argument — you make a wreck in Adventure, and within the minute there is a
// licensed salvor and an unlicensed scavenger standing over it arguing. Whose it is depends on
// where the wreck ends up. Gate: cooldown 120 s, never before simTime 30, never in Helios Prime
// (the 47-A corridor) — the replay never hears of it.

export const PL46_ARGUING_EVENT = 'plants:pl46:arguing';
export const PL46_SALVOR_EVENT = 'plants:pl46:givenToSalvor';
export const PL46_SCAVENGER_EVENT = 'plants:pl46:givenToScavenger';
export const PL46_TOWED_EVENT = 'plants:pl46:towedAway';

export const PL46_TUNING = Object.freeze({
  plId: 'pl46',
  cooldownS: 120,
  earliestSimTimeS: 30,
  arrivalRadiusWu: 140,
  giveRangeWu: 95,
  towAwayDistanceWu: 360,
  rewardCr: 450,
});

export const pl46WreckArgument = {
  modes: ['flight'],
  name: 'plants46',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._lastDispatchAt = -Infinity;
    this._active = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('entity:killed', (p) => this._onKilled(p));
  },

  _onKilled(p) {
    const s = this.state;
    if (!s || !p) return;
    if (s.run && s.run.kind === 'survival') return;
    if ((s.world && s.world.currentSectorId) === 'sector_helios_prime') return; // 47-A corridor
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    if (now < PL46_TUNING.earliestSimTimeS) return;
    if (now - this._lastDispatchAt < PL46_TUNING.cooldownS) return;
    if (this._active) return;
    const killerId = p.killerId != null ? p.killerId : (p.sourceId != null ? p.sourceId : p.attackerId);
    if (killerId == null || String(killerId) !== String(s.playerId)) return;
    const wreckPos = p.pos || (s.entities.get(p.id || p.entityId) || {}).pos;
    if (!wreckPos) return;
    if (typeof this.helpers?.spawnEntity !== 'function') return;
    this._lastDispatchAt = now;

    const salvor = this.helpers.spawnEntity({
      type: 'ship', team: 0, mass: 80, radius: 11,
      pos: { x: wreckPos.x + PL46_TUNING.arrivalRadiusWu, z: wreckPos.z + 40 }, vel: { x: 0, z: 0 },
      data: { pl46Salvor: true, nonHostile: true, scanLabel: 'LICENSED SALVOR' },
    });
    const scavenger = this.helpers.spawnEntity({
      type: 'ship', team: 0, mass: 40, radius: 8,
      pos: { x: wreckPos.x - PL46_TUNING.arrivalRadiusWu, z: wreckPos.z - 40 }, vel: { x: 0, z: 0 },
      data: { pl46Scavenger: true, nonHostile: true, scanLabel: 'SCAVENGER' },
    });
    const wreck = this.helpers.spawnEntity({
      type: 'debris', mass: 100, radius: 14, collides: true,
      pos: { x: wreckPos.x, z: wreckPos.z }, vel: { x: 0, z: 0 },
      data: { pl46Wreck: true, tetherable: true, scanLabel: 'CONTESTED WRECK' },
    });
    if (!salvor || !scavenger || !wreck) return;
    this._active = { salvorId: salvor.id, scavengerId: scavenger.id, wreckId: wreck.id };
    if (this.bus) {
      this.bus.emit(PL46_ARGUING_EVENT, { wreckId: wreck.id, t: now });
      this.bus.emit('toast', { text: 'A salvor and a scavenger are arguing over your wreck.', kind: 'info', ttl: 3.4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (!this._active) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL46_TUNING;
    const salvor = state.entities.get(this._active.salvorId);
    const scavenger = state.entities.get(this._active.scavengerId);
    const wreck = state.entities.get(this._active.wreckId);
    if (!wreck || wreck.alive === false || !wreck.pos) { this._active = null; return; }
    if (!salvor || !scavenger || !salvor.pos || !scavenger.pos) return;

    wreck.pos.x += (wreck.vel ? wreck.vel.x * dt : 0);
    wreck.pos.z += (wreck.vel ? wreck.vel.z * dt : 0);

    const distSalvor = Math.hypot(wreck.pos.x - salvor.pos.x, wreck.pos.z - salvor.pos.z);
    const distScavenger = Math.hypot(wreck.pos.x - scavenger.pos.x, wreck.pos.z - scavenger.pos.z);

    if (distSalvor <= T.giveRangeWu && distSalvor < distScavenger - 20) {
      this._resolve(state, PL46_SALVOR_EVENT, 'salvor', now);
    } else if (distScavenger <= T.giveRangeWu && distScavenger < distSalvor - 20) {
      this._resolve(state, PL46_SCAVENGER_EVENT, 'scavenger', now);
    } else if (distSalvor >= T.towAwayDistanceWu && distScavenger >= T.towAwayDistanceWu) {
      const active = this._active;
      this._active = null;
      if (this.bus) {
        this.bus.emit(PL46_TOWED_EVENT, { wreckId: active.wreckId, t: now });
        this.bus.emit('toast', { text: 'Both of them watch your wreck disappear down the lane.', kind: 'info', ttl: 3.4 });
      }
    }
  },

  _resolve(state, event, winner, now) {
    const active = this._active;
    this._active = null;
    const wreck = state.entities.get(active.wreckId);
    if (wreck) wreck.alive = false;
    if (this.bus) {
      this.bus.emit('entity:retired', { id: active.wreckId, cause: `plants:pl46:${winner}`, t: now });
      this.bus.emit(event, { wreckId: active.wreckId, t: now });
      this.bus.emit('economy:grantCredits', { amount: PL46_TUNING.rewardCr, reason: `pl46_wreck_${winner}`, label: 'WRECK RIGHTS' });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._active = null;
    this._lastDispatchAt = -Infinity;
  },
};
