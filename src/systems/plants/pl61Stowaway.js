// PL-61 Stowaway — a Wasp rides the freight strings crossing the Pit. Shove the container and
// it spills early, spun; leave it alone and it hops off behind you and joins the round.
// Invariants: deterministic (state.simTime); spawns through helpers.spawnEntity; dislodging is
// a bounded impulse through the ordinary physics seam — never a hull write.

export const PL61_DISLODGED_EVENT = 'plants:pl61:dislodged';
export const PL61_ARRIVED_EVENT = 'plants:pl61:arrived';

export const PL61_TUNING = Object.freeze({
  plId: 'pl61',
  dislodgeMinClosingWuS: 8,
  spinOutSpeedWuS: 34,
  waspMass: 18,
  waspRadius: 6,
});

function isFreightBody(e) {
  if (!e || !e.data) return false;
  const kind = e.data.kind || e.data.cargoKind || '';
  return e.type === 'container' || e.type === 'cargo'
    || e.data.freight === true || e.data.freightContainer === true
    || /freight|container/i.test(String(kind));
}

export const pl61Stowaway = {
  modes: ['swarm'],
  name: 'plants61',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._riders = new Map(); // containerId -> { waspId, droppedEarly }
    this._adopted = new Set(); // every container ever given a rider — dropped or not, never twice
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => { this._riders.clear(); this._adopted.clear(); });
  },

  update(dt, state) {
    if (!state || !state.run || state.run.kind !== 'survival') return;
    if (state.run.phase !== 'active') return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    const player = state.entities && state.entities.get(state.playerId);

    // Adopt any freight body that has no stowaway yet — one per container, deterministic.
    for (const e of list) {
      if (!isFreightBody(e) || e.alive === false || !e.pos) continue;
      if (this._riders.has(e.id) || this._adopted.has(e.id)) continue;
      if (typeof this.helpers?.spawnEntity !== 'function') continue;
      const wasp = this.helpers.spawnEntity({
        type: 'ship', team: 2, mass: PL61_TUNING.waspMass, radius: PL61_TUNING.waspRadius,
        pos: { x: e.pos.x, z: e.pos.z },
        vel: e.vel && Number.isFinite(e.vel.x) ? { x: e.vel.x, z: e.vel.z } : { x: 0, z: 0 },
        data: { pl61Stowaway: true, ridingContainerId: e.id, nonHostile: true, scanLabel: 'STOWAWAY WASP' },
      });
      this._adopted.add(e.id);
      if (wasp && wasp.id != null) this._riders.set(e.id, { waspId: wasp.id });
    }

    // Ride and release: while riding, shadow the container; once it passes behind the player
    // longitudinally, the wasp hops off and joins the fight.
    for (const [containerId, rider] of [...this._riders]) {
      const container = state.entities && state.entities.get(containerId);
      const wasp = state.entities && state.entities.get(rider.waspId);
      if (!container || container.alive === false || !wasp || wasp.alive === false) {
        this._riders.delete(containerId);
        continue;
      }
      if (rider.dropped) { this._riders.delete(containerId); continue; }
      if (container.pos && container.vel) {
        wasp.pos.x = container.pos.x;
        wasp.pos.z = container.pos.z;
        wasp.vel.x = container.vel.x;
        wasp.vel.z = container.vel.z;
      }
      if (!player || !player.pos) continue;
      // "Behind the player" along the container's travel direction: the freight has crossed
      // the player's longitudinal line and kept going.
      const cvx = Number(container.vel && container.vel.x) || 0;
      const moving = Math.abs(cvx) > 2;
      const passedBehind = moving
        ? (cvx > 0 ? container.pos.x > player.pos.x + 60 : container.pos.x < player.pos.x - 60)
        : Math.abs(container.pos.x - player.pos.x) > 120;
      if (passedBehind) {
        rider.dropped = true;
        wasp.data.nonHostile = false;
        wasp.data.ridingContainerId = null;
        if (this.bus) this.bus.emit(PL61_ARRIVED_EVENT, { waspId: wasp.id, containerId, t: now });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const closing = Number(p.closingSpeed != null ? p.closingSpeed : p.speed) || 0;
    if (closing < PL61_TUNING.dislodgeMinClosingWuS) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    for (const containerId of [aId, bId]) {
      const rider = this._riders.get(containerId);
      if (!rider || rider.dropped) continue;
      const other = s.entities && s.entities.get(containerId === aId ? bId : aId);
      // Only a player-driven hit dislodges early: the player themselves or a stamped thrown body.
      const playerDriven = (containerId === aId ? bId : aId) === s.playerId
        || !!(other && other.data && ((other.data.thrownByPlayerUntil || 0) >= now - 4
          || other.data.lastThrowerId === s.playerId || other.data.thrownBy === s.playerId
          || other.data.thrownBy === 'player' || (other.data.energisedUntil || 0) >= now));
      if (!playerDriven) continue;
      const wasp = s.entities && s.entities.get(rider.waspId);
      if (!wasp || wasp.alive === false) continue;
      rider.dropped = true;
      wasp.data.nonHostile = false;
      wasp.data.ridingContainerId = null;
      // Spun outward, away from the hit.
      const dx = wasp.pos.x - (other && other.pos ? other.pos.x : wasp.pos.x - 1);
      const dz = wasp.pos.z - (other && other.pos ? other.pos.z : wasp.pos.z);
      const len = Math.hypot(dx, dz) || 1;
      wasp.vel.x = (dx / len) * PL61_TUNING.spinOutSpeedWuS;
      wasp.vel.z = (dz / len) * PL61_TUNING.spinOutSpeedWuS + 9;
      this.bus.emit(PL61_DISLODGED_EVENT, { waspId: wasp.id, containerId, t: now });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    if (this._riders) this._riders.clear();
    if (this._adopted) this._adopted.clear();
  },
};
