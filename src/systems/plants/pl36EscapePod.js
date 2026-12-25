// PL-36 The escape pod — a pilot drifts toward a hazard holding something valuable. Tow the pod
// clear, take the thing, or do both. Do nothing and the hazard keeps them.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL36_RESCUED_EVENT = 'plants:pl36:rescued';
export const PL36_TAKEN_EVENT = 'plants:pl36:thingTaken';
export const PL36_LOST_EVENT = 'plants:pl36:lost';

export const PL36_TUNING = Object.freeze({
  plId: 'pl36',
  spawnPos: Object.freeze(sectorLocalToGlobalForSector({ x: -1160, z: -720 }, 'sector_vesta_forge')),
  hazardPos: Object.freeze(sectorLocalToGlobalForSector({ x: -860, z: -720 }, 'sector_vesta_forge')),
  hazardRadiusWu: 70,
  activationRadiusWu: 640,
  driftSpeedWuS: 18,
  rescueDistanceWu: 240,
  takeRangeWu: 60,
  rescueRewardCr: 900,
  thingRewardCr: 650,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL36_SECTOR = 'sector_vesta_forge';

export const pl36EscapePod = {
  modes: ['flight'],
  sectors: Object.freeze([PL36_SECTOR]),
  name: 'plants36',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._podId = null;
    this._thingId = null;
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL36_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL36_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.spawnPos.x, player.pos.z - T.spawnPos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const dirX = T.hazardPos.x - T.spawnPos.x;
      const dirZ = T.hazardPos.z - T.spawnPos.z;
      const d = Math.hypot(dirX, dirZ) || 1;
      const pod = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 30, radius: 8,
        pos: { ...T.spawnPos },
        vel: { x: (dirX / d) * T.driftSpeedWuS, z: (dirZ / d) * T.driftSpeedWuS },
        data: { pl36Pod: true, tetherable: true, nonHostile: true, scanLabel: 'ESCAPE POD' },
      });
      if (pod && pod.id != null) this._podId = pod.id;
      const thing = kept(this, 'plantsPl36Case') ? null : this.helpers.spawnEntity({
        type: 'debris', mass: 10, radius: 4, collides: true,
        pos: { x: T.spawnPos.x - 22, z: T.spawnPos.z + 14 },
        vel: { x: (dirX / d) * T.driftSpeedWuS, z: (dirZ / d) * T.driftSpeedWuS },
        data: { pl36Thing: true, tetherable: true, nonHostile: true, scanLabel: 'SEALED CASE' },
      });
      if (thing && thing.id != null) this._thingId = thing.id;
      return;
    }
    if (this._resolved) return;

    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos || !pod.vel) return;
    pod.pos.x += pod.vel.x * dt;
    pod.pos.z += pod.vel.z * dt;
    const distHazard = Math.hypot(pod.pos.x - T.hazardPos.x, pod.pos.z - T.hazardPos.z);

    // Take the thing.
    const thing = this._thingId != null && state.entities.get(this._thingId);
    if (thing && thing.alive !== false && thing.pos && !thing.data.taken
      && Math.hypot(player.pos.x - thing.pos.x, player.pos.z - thing.pos.z) <= T.takeRangeWu) {
      thing.data.taken = keep(this, 'plantsPl36Case');
      thing.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: thing.id, cause: 'plants:pl36:taken', t: now });
        this.bus.emit(PL36_TAKEN_EVENT, { thingId: thing.id, t: now });
        this.bus.emit('economy:grantCredits', { amount: T.thingRewardCr, reason: 'pl36_sealed_case', label: 'SEALED CASE' });
      }
    }

    // Tow clear — rescued. The pod starts in the drift and only the Line (or a player-attributed
    // shove) counts as a rescue: drifting past the hazard at a distance is not one.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(pod.id) && String(att.ownerId) === String(state.playerId));
    if (latched) this._playerTouched = true;
    if (!pod.data.rescued && this._playerTouched && distHazard >= T.rescueDistanceWu) {
      {
        pod.data.rescued = true;
        this._resolved = keep(this);
        if (this.bus) {
          this.bus.emit(PL36_RESCUED_EVENT, { podId: pod.id, t: now });
          this.bus.emit('economy:grantCredits', { amount: T.rescueRewardCr, reason: 'pl36_pod_rescue', label: 'POD RESCUE' });
          this.bus.emit('toast', { text: 'Pod clear — pilot flashes thanks.', kind: 'good', ttl: 3.4 });
        }
        return;
      }
    }

    // Into the hazard untouched: lost.
    if (distHazard <= T.hazardRadiusWu) {
      this._resolved = true;
      pod.alive = false;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: pod.id, cause: 'plants:pl36:lost', t: now });
        this.bus.emit(PL36_LOST_EVENT, { podId: pod.id, t: now });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._podId = null;
    this._thingId = null;
    this._resolved = false;
  },
};
