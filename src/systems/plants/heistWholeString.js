// 13_JOBS_AND_HEISTS.md — Tethys, Heist: The Whole String (wants Line Class III).
// A coupled mega-string of freight containers sits on the border track between Customs and
// the Pitborn. A thin line drags the string off the track at a crawl, a Class III line at full
// pace, and every alarm in the junction rings at once. Clear the yard and Kessler
// reads the scale: "Twelve point four. Again. Interesting."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat,
// no job required.

import { roadsideJob, drift, playerAttached } from '../plantLane.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { heavyHaulPace } from '../../data/lineProgression.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_STRING_COMPLETED = 'jobs13:wholeString:completed';

export const J13_STRING_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1180, z: 1140 }, 'sector_tethys_junction')),
  sector: 'sector_tethys_junction',
  activationRadiusWu: 640,
  trackBreakWu: 260,
  clearWu: 420,
  wantsLineClass: 3,
  payoutCr: 5500,
});

const T = J13_STRING_TUNING;

export const heistWholeString = roadsideJob({
  name: 'heistWholeString', site: T,
  settled: world => world.wholeStringHeistDone === true,
  reset() {
    this._stringId = null;
    this._slowNoted = false;
    this._pursuitRaised = false;
  },

  spawn() {
    const string = this.helpers.spawnEntity({
      type: 'prop', mass: 480, radius: 18,
      pos: { ...T.anchor }, vel: { x: 0, z: 0 },
      data: { heistStringLead: true, tetherable: true, nonHostile: true, scanLabel: 'COUPLED FREIGHT STRING', trackLocked: true },
    });
    if (string && string.id != null) this._stringId = string.id;
  },
  step(dt, state, player, now) {
    const string = this._stringId != null && state.entities.get(this._stringId);
    if (!string || string.alive === false || !string.pos) return;
    if (!string.vel) string.vel = { x: 0, z: 0 };

    const latched = playerAttached(state, string);
    if (!latched) {
      string.vel.x *= (1 - 0.4 * dt);
      string.vel.z *= (1 - 0.4 * dt);
      drift(string, dt);
      return;
    }

    const pace = heavyHaulPace(state, T.wantsLineClass);
    if (pace < 1 && !this._slowNoted) {
      this._slowNoted = true;
      this.bus?.emit('toast', { text: 'It moves. Slowly.', kind: 'info', ttl: 3 });
    }

    // The line takes the strain and the whole string comes off the track.
    const dx = player.pos.x - string.pos.x;
    const dz = player.pos.z - string.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    string.vel.x = (dx / d) * 24 * pace;
    string.vel.z = (dz / d) * 24 * pace;
    drift(string, dt);

    const offTrack = distXZDefaulted(string.pos, T.anchor);
    if (!this._pursuitRaised && offTrack >= T.trackBreakWu) {
      this._pursuitRaised = true;
      if (string.data) string.data.trackLocked = false;
      if (this.bus) {
        this.bus.emit('heat:add', { delta: 2, reason: 'whole_string_heist' });
        this.bus.emit('jobs13:wholeString:pursuit', { t: now });
        this.bus.emit('toast', { text: 'Customs and Pitborn both light up — the whole string is moving.', kind: 'warn', ttl: 4 });
      }
    }

    if (this._pursuitRaised && offTrack >= T.clearWu) {
      this._done = true;
      state.world.wholeStringHeistDone = true;
      if (this.bus) {
        this.bus.emit(J13_STRING_COMPLETED, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_whole_string', label: 'THE WHOLE STRING' });
        this.bus.emit('toast', { text: "Kessler: 'Twelve point four. Again. Interesting.'", kind: 'good', ttl: 4.4 });
      }
    }
  },
});
