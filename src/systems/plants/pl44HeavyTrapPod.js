// PL-44 The heavy trap — a distress pod in Sker that is way too heavy on the Line for an escape
// pod, and two raiders waiting behind a rock. The tell is physical. So is the answer.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL44_REVERSED_EVENT = 'plants:pl44:trapReversed';
export const PL44_SPRUNG_EVENT = 'plants:pl44:ambushSprung';

export const PL44_TUNING = Object.freeze({
  plId: 'pl44',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 980, z: 820 }, 'sector_sker_haven')),
  activationRadiusWu: 620,
  podMass: 320,
  lurkDistanceWu: 220,
  throwHitRangeWu: 95,
  springRangeWu: 80,
  rewardCr: 950,
});

export const pl44HeavyTrapPod = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_sker_haven']),
  name: 'plants44',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._podId = null;
    this._raiderIds = [];
    this._resolved = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_sker_haven') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL44_TUNING;

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const pod = this.helpers.spawnEntity({
        type: 'debris', mass: T.podMass, radius: 10, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: {
          pl44TrapPod: true, tetherable: true, scanLabel: 'ESCAPE POD — DISTRESS',
          latchNote: 'Way too heavy for an escape pod.',
        },
      });
      if (pod && pod.id != null) this._podId = pod.id;
      for (let i = 0; i < 2; i++) {
        const raider = this.helpers.spawnEntity({
          type: 'ship', team: 2, mass: 48, radius: 9,
          pos: { x: T.anchor.x - T.lurkDistanceWu, z: T.anchor.z - 40 + i * 80 },
          vel: { x: 0, z: 0 },
          data: { pl44Ambush: true, scanLabel: 'LURKING RAIDER', hull: 80, hullMax: 80 },
        });
        if (raider && raider.id != null) this._raiderIds.push(raider.id);
      }
      return;
    }
    if (this._resolved) return;

    const pod = this._podId != null && state.entities.get(this._podId);
    if (!pod || pod.alive === false || !pod.pos || !pod.vel) return;
    pod.pos.x += pod.vel.x * dt;
    pod.pos.z += pod.vel.z * dt;

    const raiders = this._raiderIds.map((id) => state.entities.get(id)).filter((r) => r && r.alive !== false);

    // The reversal: their own decoy, express-delivered.
    const playerThrew = Number(pod.data.thrownByPlayerUntil) > now
      || (pod.data.lastThrowerId != null && String(pod.data.lastThrowerId) === String(state.playerId));
    if (playerThrew) {
      for (const raider of raiders) {
        if (!raider.pos) continue;
        if (Math.hypot(pod.pos.x - raider.pos.x, pod.pos.z - raider.pos.z) <= T.throwHitRangeWu) {
          this._resolved = keep(this);
          raider.hull = 0;
          raider.alive = false;
          if (this.bus) {
            this.bus.emit('entity:retired', { id: raider.id, cause: 'plants:pl44:crushed', t: now });
            this.bus.emit(PL44_REVERSED_EVENT, { raiderId: raider.id, podId: pod.id, t: now });
            this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl44_trap_reversed', label: 'TRAP REVERSED' });
            this.bus.emit('toast', { text: 'Turned their own decoy into a wrecking ball.', kind: 'good', ttl: 3.6 });
          }
          return;
        }
      }
    }

    // Walked right up to it: sprung.
    if (Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= T.springRangeWu) {
      this._resolved = true;
      for (const raider of raiders) {
        if (raider.data) raider.data.ambushActive = true;
        if (raider.vel) {
          const dx = player.pos.x - raider.pos.x;
          const dz = player.pos.z - raider.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          raider.vel.x = (dx / d) * 60;
          raider.vel.z = (dz / d) * 60;
        }
      }
      if (this.bus) this.bus.emit(PL44_SPRUNG_EVENT, { t: now });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._podId = null;
    this._raiderIds = [];
    this._resolved = false;
  },
};
