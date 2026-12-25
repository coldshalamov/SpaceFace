// PL-39 "Hold this." — a patrol chasing a smuggler through Ceres, and as you come up on them the
// smuggler flings a pod right across your bow. Keep it, hand it over, or return to sender.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL39_TOSSED_EVENT = 'plants:pl39:tossed';
export const PL39_KEPT_EVENT = 'plants:pl39:kept';
export const PL39_HANDED_EVENT = 'plants:pl39:handedOver';
export const PL39_THROWN_BACK_EVENT = 'plants:pl39:thrownBack';

export const PL39_TUNING = Object.freeze({
  plId: 'pl39',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1080, z: 680 }, 'sector_ceres_belt')),
  activationRadiusWu: 640,
  tossRangeWu: 360,
  keepDistanceWu: 420,
  handoverRangeWu: 120,
  throwbackRangeWu: 90,
  keepRewardCr: 700,
  handoverRewardCr: 600,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL39_SECTOR = 'sector_ceres_belt';

export const pl39HoldThis = {
  modes: ['flight'],
  sectors: Object.freeze([PL39_SECTOR]),
  name: 'plants39',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._smugglerId = null;
    this._patrolId = null;
    this._podId = null;
    this._tossed = false;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL39_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL39_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const smuggler = this.helpers.spawnEntity({
        type: 'ship', team: 2, mass: 55, radius: 9,
        pos: { ...T.anchor }, vel: { x: 34, z: 0 },
        data: { pl39Smuggler: true, scanLabel: 'RUNNING SMUGGLER' },
      });
      if (smuggler && smuggler.id != null) this._smugglerId = smuggler.id;
      const patrol = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 90, radius: 12,
        pos: { x: T.anchor.x - 160, z: T.anchor.z }, vel: { x: 36, z: 0 },
        data: { pl39Patrol: true, nonHostile: true, scanLabel: 'PATROL' },
      });
      if (patrol && patrol.id != null) this._patrolId = patrol.id;
      return;
    }

    const smuggler = this._smugglerId != null && state.entities.get(this._smugglerId);
    const patrol = this._patrolId != null && state.entities.get(this._patrolId);
    if (!smuggler || smuggler.alive === false || !smuggler.pos || !smuggler.vel) return;
    // The chase runs downlane.
    smuggler.pos.x += smuggler.vel.x * dt;
    smuggler.pos.z += smuggler.vel.z * dt;
    if (patrol && patrol.alive !== false && patrol.pos && patrol.vel) {
      patrol.pos.x += patrol.vel.x * dt;
      patrol.pos.z += patrol.vel.z * dt;
    }

    // The toss: close enough, and the pod comes across your bow.
    if (!this._tossed) {
      if (Math.hypot(player.pos.x - smuggler.pos.x, player.pos.z - smuggler.pos.z) <= T.tossRangeWu
        && typeof this.helpers?.spawnEntity === 'function') {
        this._tossed = true;
        const dx = player.pos.x - smuggler.pos.x;
        const dz = player.pos.z - smuggler.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const pod = this.helpers.spawnEntity({
          type: 'debris', mass: 14, radius: 5, collides: true,
          pos: { x: smuggler.pos.x, z: smuggler.pos.z },
          vel: { x: (dx / d) * 70, z: (dz / d) * 70 },
          data: { pl39Pod: true, tetherable: true, scanLabel: 'UNMARKED POD', thrownAt: now },
        });
        if (pod && pod.id != null) this._podId = pod.id;
        if (this.bus) {
          this.bus.emit(PL39_TOSSED_EVENT, { podId: this._podId, t: now });
          this.bus.emit('toast', { text: 'Hold this.', kind: 'info', ttl: 2.6 });
        }
      }
      return;
    }

    if (this._resolved) return;
    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos || !pod.vel) return;
    pod.pos.x += pod.vel.x * dt;
    pod.pos.z += pod.vel.z * dt;

    // Returned to sender: a player-thrown pod back at the smuggler.
    const playerThrew = Number(pod.data.thrownByPlayerUntil) > now
      || (pod.data.lastThrowerId != null && String(pod.data.lastThrowerId) === String(state.playerId));
    if (playerThrew && Math.hypot(pod.pos.x - smuggler.pos.x, pod.pos.z - smuggler.pos.z) <= T.throwbackRangeWu) {
      this._resolved = true;
      smuggler.data.tumbled = true;
      if (smuggler.vel) { smuggler.vel.x *= 0.3; smuggler.vel.z = 40; }
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:returned', t: now });
        this.bus.emit(PL39_THROWN_BACK_EVENT, { podId: pod.id, t: now });
        this.bus.emit('toast', { text: 'Returned to sender.', kind: 'good', ttl: 3.0 });
      }
      return;
    }

    // Handed over: brought to the patrol.
    if (patrol && patrol.alive !== false && patrol.pos
      && Math.hypot(pod.pos.x - patrol.pos.x, pod.pos.z - patrol.pos.z) <= T.handoverRangeWu) {
      this._resolved = keep(this);
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:handedOver', t: now });
        this.bus.emit(PL39_HANDED_EVENT, { podId: pod.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.handoverRewardCr, reason: 'pl39_handed_over', label: 'PATROL RECEIPT' });
        this.bus.emit('toast', { text: 'Patrol logs the pod — clean slate.', kind: 'good', ttl: 3.2 });
      }
      return;
    }

    // Kept: hauled far from the patrol while player-attributed.
    if (patrol && patrol.pos) {
      const distPatrol = Math.hypot(pod.pos.x - patrol.pos.x, pod.pos.z - patrol.pos.z);
      const playerNearPod = Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= 130;
      if (distPatrol >= T.keepDistanceWu && playerNearPod) {
        this._resolved = keep(this);
        pod.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl39:kept', t: now });
          this.bus.emit(PL39_KEPT_EVENT, { podId: pod.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.keepRewardCr, reason: 'pl39_kept_pod', label: 'UNMARKED POD' });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._smugglerId = null;
    this._patrolId = null;
    this._podId = null;
    this._tossed = false;
    this._resolved = false;
  },
};
