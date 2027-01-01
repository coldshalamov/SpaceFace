// PL-86 Itemised — wreck three parked ships and Tolliver arrives with a clipboard,
// reading the list. You can settle it at a dock, or you can try to lose him.

import * as lifecycle from '../plantLifecycle.js';
import { isHostileToPlayer } from '../scannerReadModel.js';
import { clearFarPoint, sendOff, stepLeaving, dropLeaving } from '../plantSupport.js';
export const PL86_ARRIVED_EVENT = 'plants:pl86:tolliverArrived';
export const PL86_PAID_EVENT = 'plants:pl86:paid';
export const PL86_LOST_EVENT = 'plants:pl86:lostHim';

export const PL86_TUNING = Object.freeze({
  plId: 'pl86',
  wrecksNeeded: 3,
  fineCredits: 900,
  loseRangeWu: 950,
  followDistanceWu: 120,
  parkedSpeedWu: 4,
  stationRangeWu: 1200,
});

function nearStation(pos, state) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
  const maxR = PL86_TUNING.stationRangeWu;
  const indexed = state.entityIndex && Array.isArray(state.entityIndex.stations) ? state.entityIndex.stations : null;
  if (indexed) {
    for (const s of indexed) {
      if (s && s.alive !== false && s.pos && Math.hypot(pos.x - s.pos.x, pos.z - s.pos.z) <= maxR) return true;
    }
  }
  const activeStations = state.world && state.world.activeSector && Array.isArray(state.world.activeSector.stations)
    ? state.world.activeSector.stations : null;
  if (activeStations) {
    for (const s of activeStations) {
      if (s && s.pos && Math.hypot(pos.x - s.pos.x, pos.z - s.pos.z) <= maxR) return true;
    }
  }
  const list = Array.isArray(state.entityList) ? state.entityList : [];
  for (const e of list) {
    if (e && e.type === 'station' && e.alive !== false && e.pos
      && Math.hypot(pos.x - e.pos.x, pos.z - e.pos.z) <= maxR) return true;
  }
  return false;
}

function isParkedShip(state, target, payload) {
  if (payload.parked === true) return true;
  if (!target) return false;
  const d = target.data || {};
  if (d.parked === true || d.parkedNoseIn === true || d.ai?.archetype === 'parked') return true;
  if (target.type !== 'ship' || target.id === state.playerId) return false;
  if (payload.targetHostileToPlayer === true) return false;
  if (d.playerOwned || d.wingman || d.isGate || d.isWormhole || d.disabled || d.derelict) return false;
  const player = state.entities && state.entities.get(state.playerId);
  if (isHostileToPlayer(target, player?.team ?? 0, state)) return false;
  const speed = Math.hypot(Number(target.vel?.x) || 0, Number(target.vel?.z) || 0);
  if (speed > PL86_TUNING.parkedSpeedWu) return false;
  const pos = target.pos || payload.pos;
  return !!(pos && nearStation(pos, state));
}

export const pl86Itemised = {
  modes: ['flight'],
  name: 'plants86',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._active = false;
    this._tolliverId = null;
    this._resolved = false;
    this._announced = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('entity:killed', (p) => {
      const state = this.state;
      if (!state || this._resolved) return;
      if (!p || p.killerId !== state.playerId) return;
      const targetId = p.id != null ? p.id : p.targetId;
      const target = targetId != null && state.entities && state.entities.get(targetId);
      if (target?.data?.pl86Tolliver || !isParkedShip(state, target, p)) return;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl86ParkedWrecked = (world.pl86ParkedWrecked | 0) + 1;
    });
    on('dock:docked', (p) => {
      const state = this.state;
      if (!state || !this._active || this._resolved) return;
      const actorId = p && (p.shipId != null ? p.shipId : p.entityId);
      if (!p || (actorId != null && actorId !== state.playerId)) return;
      this._resolved = true;
      this._active = false;
      if (this.bus) {
        this.bus.emit('economy:chargeCredits', { amount: PL86_TUNING.fineCredits, reason: 'plants:pl86:itemised' });
        this.bus.emit(PL86_PAID_EVENT, { amount: PL86_TUNING.fineCredits });
        this.bus.emit('toast', { text: 'Tolliver ticks the last line. Settled.', kind: 'info', ttl: 3.5 });
      }
      const tol = this._tolliverId != null && state.entities && state.entities.get(this._tolliverId);
      if (tol?.data?.pl86Tolliver) sendOff(this, tol.id);
    });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    stepLeaving(this);
    const world = state.world || {};
    const T = PL86_TUNING;

    if (!this._active && !this._resolved && (world.pl86ParkedWrecked | 0) >= T.wrecksNeeded) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._active = true;
      this._announced = false;
      const speed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
      const bearing = speed > 5 ? Math.atan2(player.vel.z, player.vel.x) + Math.PI : (player.rot || 0) + Math.PI;
      const pos = clearFarPoint(state, player.pos, bearing);
      if (!pos) { this._active = false; return; }
      const tol = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 60, radius: 9,
        pos, vel: { x: 0, z: 0 },
        data: { pl86Tolliver: true, nonHostile: true, transitCritical: true, scanLabel: 'TOLLIVER — CLIPBOARD' },
      });
      if (tol && tol.id != null) this._tolliverId = tol.id;
      return;
    }

    if (this._active && !this._resolved) {
      const tol = this._tolliverId != null && state.entities.get(this._tolliverId);
      // Shot, or left behind by a jump: the visit is over. He does not come round a second time.
      if (!tol || tol.alive === false || !tol.data?.pl86Tolliver) {
        this._resolved = true;
        this._active = false;
        this.bus?.emit(PL86_LOST_EVENT, {});
        return;
      }
      // He follows, close enough to read the list out loud.
      const dx = player.pos.x - tol.pos.x;
      const dz = player.pos.z - tol.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (!this._announced && dist <= 200) {
        this._announced = true;
        if (this.bus) {
          this.bus.emit(PL86_ARRIVED_EVENT, { count: world.pl86ParkedWrecked });
          this.bus.emit('toast', { text: 'Tolliver falls in behind you with a clipboard, reading the list.', kind: 'warn', ttl: 4.2 });
        }
      }
      if (dist > T.followDistanceWu && tol.vel) {
        const pace = Math.min(60, dist - T.followDistanceWu + 20);
        tol.vel.x = (dx / dist) * pace;
        tol.vel.z = (dz / dist) * pace;
      } else if (tol.vel) {
        tol.vel.x = player.vel ? player.vel.x || 0 : 0;
        tol.vel.z = player.vel ? player.vel.z || 0 : 0;
      }
      if (dist > T.loseRangeWu) {
        this._resolved = true;
        this._active = false;
        sendOff(this, tol.id);
        if (this.bus) {
          this.bus.emit(PL86_LOST_EVENT, {});
          this.bus.emit('toast', { text: 'The clipboard recedes. Tolliver writes you off — for now.', kind: 'info', ttl: 3.8 });
        }
      }
    }
  },

  destroy() {
    dropLeaving(this);
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._active = false;
    this._tolliverId = null;
    this._resolved = false;
    this._announced = false;
  },
};
