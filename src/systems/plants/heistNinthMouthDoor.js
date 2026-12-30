// 13_JOBS_AND_HEISTS.md — Ceres, Heist: The Door (wants Line Class IV).
// The sealed door at the back of the Ninth Mouth. A thin line drags it open at a crawl, a Class IV
// line at full pace, on a Weight-thread cache that reads 12.4 heavier than its volume.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { roadsideJob, playerAttached } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { heavyHaulPace } from '../../data/lineProgression.js';
import { distXZDefaulted } from '../../core/math.js';
import { cruise, slow, steerTo } from '../plantMotion.js';

export const J13_NINTH_COMPLETED = 'jobs13:ninthDoor:completed';

export const J13_NINTH_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1460, z: 1280 }, 'sector_ceres_belt')),
  sector: 'sector_ceres_belt',
  activationRadiusWu: 600,
  slideWu: 140,
  wantsLineClass: 4,
  payoutCr: 7500,
  relicCollectWu: 70,
  relicTowClearWu: 220,
});

const T = J13_NINTH_TUNING;

export const heistNinthMouthDoor = roadsideJob({
  name: 'heistNinthMouthDoor', site: T,
  settled: world => world.ninthMouthDoorOpened === true,
  reset() {
    this._doorId = null;
    this._relicId = null;
    this._slowNoted = false;
    this._opened = false;
  },

  spawn() {
    const door = this.helpers.spawnEntity({
      type: 'prop', mass: 620, radius: 22,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      data: { heistNinthDoor: true, tetherable: true, nonHostile: true, scanLabel: 'NINTH MOUTH DOOR', sealed: true },
    });
    if (door && door.id != null) this._doorId = door.id;
  },
  step(dt, state, player, now) {
    // Once open, the relic sits in the dark behind the door frame.
    if (this._opened) {
      const relic = this._relicId != null && state.entities.get(this._relicId);
      if (!relic || relic.alive === false || !relic.pos) return;
      const relicLatched = state.combat && state.combat.attachments && state.combat.attachments.byId
        && Object.values(state.combat.attachments.byId).some((att) => att
          && String(att.targetId) === String(relic.id) && String(att.ownerId) === String(state.playerId));
      if (relicLatched) {
        steerTo(relic, player.pos.x, player.pos.z, 24);
      } else {
        slow(relic, 0.4, dt);
      }
      const recovered = distXZDefaulted(player.pos, relic.pos) <= T.relicCollectWu
        || distXZDefaulted(relic.pos, T.anchor) >= T.relicTowClearWu;
      if (recovered) {
        this._done = true;
        state.world.ninthMouthDoorOpened = true;
        if (this.bus) {
          this.bus.emit(J13_NINTH_COMPLETED, { t: now });
          this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_ninth_door', label: 'WEIGHT-THREAD RELIC' });
          this.bus.emit('toast', { text: 'Weight-thread relic recovered — scale reads 12.4 heavier than it looks.', kind: 'good', ttl: 4.4 });
        }
      }
      return;
    }

    const door = this._doorId != null && state.entities.get(this._doorId);
    if (!door || door.alive === false || !door.pos) return;

    const latched = playerAttached(state, door);
    if (!latched) {
      cruise(door, 0, 0); // it stays where the track holds it
      return;
    }

    const pace = heavyHaulPace(state, T.wantsLineClass);
    if (pace < 1 && !this._slowNoted) {
      this._slowNoted = true;
      this.bus?.emit('toast', { text: 'It moves. Slowly.', kind: 'info', ttl: 3 });
    }

    // The door slides on its track, grinding open.
    steerTo(door, player.pos.x, player.pos.z, 20 * pace);

    if (!this._opened && distXZDefaulted(door.pos, T.anchor) >= T.slideWu) {
      this._opened = true;
      if (door.data) door.data.sealed = false;
      if (this.bus) {
        this.bus.emit('jobs13:ninthDoor:opened', { t: now });
        this.bus.emit('presentation:vfxCue', { id: 'thermal.mark', kind: 'thermalMark',
          pos: { x: door.pos.x, z: door.pos.z }, radius: 22, life: 1.2, color: '#8a929c' });
        this.bus.emit('toast', { text: 'The Ninth Mouth door grinds open on its track.', kind: 'info', ttl: 3.4 });
      }
      if (typeof this.helpers?.spawnEntity === 'function') {
        const relic = this.helpers.spawnEntity({
          type: 'prop', mass: 90, radius: 9,
          pos: { x: T.anchor.x + 14, z: T.anchor.z + 10 }, vel: { x: 0, z: 0 },
          data: { heistHeavyCrate: true, tetherable: true, nonHostile: true, scanLabel: 'WEIGHT-THREAD RELIC' },
        });
        if (relic && relic.id != null) this._relicId = relic.id;
      }
    }
  },
});
